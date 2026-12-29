// Data-only policy and turn runner. Native handlers live in device.js.
const pages = {
 home:"Home",feed:"Feed",chats:"Chats",cart:"Cart",account:"Account",profile:"Account",
 checkout:"Checkout",orders:"Orders",wishlist:"Collections",collections:"Collections",notifications:"Notifications",
 addresses:"Addresses",settings:"Settings",security:"Security",search:"Search",categories:"Categories",
 stores:"Stores",nearby:"Nearby",map:"Nearby",services:"Services",bookings:"Bookings",
 help:"HelpSupport",terms:"Terms",privacyPolicy:"PrivacyPolicy",privacySettings:"PrivacySettings",
 profileEdit:"ProfileEdit",storeRegistration:"StoreRegistration",following:"Following",
 sellerAdmin:"Account",sellerProfile:"SellerProfile",storefrontEditor:"StorefrontEditor",serviceStudio:"ServiceStudio",
 businessMap:"BusinessMap",statusCreator:"StatusCreator",payments:"Payments"
};
const sellerPages=["sellerAdmin","sellerProfile","storefrontEditor","serviceStudio","businessMap","statusCreator","payments"];
export function policy(raw,role){
 let value=raw;
 if(typeof raw==="string"){try{value=JSON.parse(raw)}catch{value={}}}
 const seller=role==="seller"&&value?.seller!==false;
 const canNavigate=value?.navigation!==false;
 const allowed=Object.entries(pages).filter(([key])=>canNavigate&&(seller||!sellerPages.includes(key)));
 return {seller,pages:Object.fromEntries(allowed),canNavigate,actions:value?.actions!==false,
 cart:value?.cart!==false,confirm:value?.confirm!==false,personal:value?.personal!==false,
 steps:Math.max(1,Math.min(8,Math.floor(Number(value?.steps)||5)))};
}
const kinds=["products","services","stores","orders","bookings"];
export function remember(messages){
 const previous=messages.slice().reverse().find(m=>m.role==="assistant"&&kinds.some(k=>m[k]?.length));
 if(!previous)return {};
 return Object.fromEntries(kinds.filter(k=>previous[k]?.length).map(k=>[k,previous[k].slice(0,8)]));
}
export function references(groups){
 return Object.fromEntries(["products","services","stores"].filter(k=>groups[k]?.length).map(k=>[k,groups[k].map(x=>({
 id:x.id,title:String(x.title||x.name||"").slice(0,90),price:x.price,discount:x.discount,pricing:x.pricing,rating:x.rating,
 seller_id:x.seller_id?.id||x.seller_id
 }))]));
}
export function quickPlan(text,groups,config){
 const t=text.trim().toLowerCase().replace(/[.!?]+$/,"");
 const call=(name,args={})=>({toolCalls:[{name,args}]});
 if(/^(go back|back|previous page)$/.test(t))return call("go_back");
 if(/^(show |list |check |track )?my (recent )?(orders|bookings)$/.test(t))return call(t.endsWith("orders")?"get_my_orders":"get_my_bookings");
 if(/^(scroll|move) (up|down)$/.test(t))return call("scroll",{direction:t.split(" ")[1]});
 const comparison=t.match(/^compare(?: the)?(?: (?:first|top) (two|three|four|[2-4]))?(?: (products|services|these|them|results))?$/);
 if(comparison){
   const choices=["products","services"].filter(k=>groups[k]?.length&&(!["products","services"].includes(comparison[2])||comparison[2]===k));
   if(choices.length!==1)return {reply:"Which products or services should I compare?"};
   const kind=choices[0], count=({two:2,three:3,four:4})[comparison[1]]||Number(comparison[1])||4;
   return call("compare_results",{kind,ids:groups[kind].slice(0,count).map(x=>x.id)});
 }
 const ordinal=t.match(/^(?:open|show me|view) (?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|[1-8])(?: (one|product|store|service|booking|order))?$/);
 if(ordinal){
 const choices=kinds.filter(k=>groups[k]?.length&&(!ordinal[2]||ordinal[2]==="one"||k===ordinal[2]+"s"));
 if(choices.length!==1)return {reply:"Which product, service, store or appointment do you mean?"};
 const k=choices[0],index=Number(ordinal[1])-1;
 const n=Number.isNaN(index)?["first","second","third","fourth","fifth","sixth","seventh","eighth"].indexOf(ordinal[1]):index;
 const item=groups[k][n];
 if(!item)return {reply:"That result isn’t in the list. Which one should I open?"};
 return call("open_result",{kind:k,id:item.id});
 }
 const match=t.match(/^(?:open|go to|take me to|navigate to|show me) (?:my |the )?([a-z ]+?)(?: page| screen)?$/);
 if(!match)return null;
 const normalized=match[1].replaceAll(" ","");
 const key=Object.keys(config.pages).find(k=>k.toLowerCase()===normalized||config.pages[k].toLowerCase()===normalized);
 return key?call("navigate_to_page",{page:key}):null;
}

export async function runTurn({text,image,history,config,plan,execute,observe,signal,progress}){
 const memory=remember(history);
 const results={},tools=[],observations=[],seen=new Set();
 const guard=()=>{if(signal.aborted)throw Error("Cancelled")};
 const local=!image&&quickPlan(text,memory,config);
 const finish=reply=>({...results,tools,reply:reply||"What would you like to do next?"});
 let remaining=config.steps;
 while(remaining>0){
 guard();
 const groups={...memory,...results};
 const state=observe();
 progress(local?"Checking the app…":observations.length?"Checking the result…":"Looking into your request…");
 const response=local||await plan({version:2,remaining,state,results:references(groups),filters:results.filters,observations});
 guard();
 remaining-=Math.max(1,Math.min(remaining,Number(response.iterations)||1));
 for(const k of kinds){
 if(!Array.isArray(response[k])||!response[k].length)continue;
 results[k]=[...new Map([...(results[k]||[]),...response[k]].filter(x=>x?.id).map(x=>[x.id,x])).values()].slice(0,8);
 }
 if(response.filters)results.filters=response.filters;
 if(response.comparison)results.comparison=response.comparison;
 for(const tool of response.searches||[])tools.push(tool);
 const calls=response.toolCalls||[];
 if(!calls.length){
 const last=observations.at(-1);
 if(last && last.status!=="done" && !response.reply)return finish(last.message);
 return finish(response.reply||last?.message);
 }
 // A v2 device request is a barrier. Never execute a speculative batch after it.
 for(const call of calls.slice(0,response.resume?1:4)){
 guard();
 const key=JSON.stringify([call.name,call.args,state.route,state.id]);
 if(seen.has(key))return finish(observations.at(-1)?.message||"I stopped a repeated action.");
 seen.add(key);
 let result;
 try{result=await execute(call,{...memory,...results},progress)}
 catch(error){guard();result={status:"error",message:error?.publicMessage||"I couldn’t verify that action. Check the app before retrying."}}
 guard();
 const {status,message,detail,label}=result;
 tools.push({name:call.name,status,label:label||call.name.replaceAll("_"," "),message});
 for(const k of kinds)if(result[k])results[k]=result[k];
 if(result.comparison){
   results.comparison=result.comparison;
   for(const k of kinds)if(k!==result.comparison)delete results[k];
 }
 observations.push({name:call.name,status,message,detail});
 if(status!=="done"||result.stop)return finish(message);
 }
 if(local||!response.resume||!remaining)return finish(observations.at(-1)?.message);
 }
 return finish(observations.at(-1)?.message);
}
