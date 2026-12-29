import {navigationRef as nav,goBack} from "../../utils/navigationRef";
import {supabase} from "../../lib/supabase";
import {actionsFor,scrollFor} from "../../hooks/useAssistantActions";
import {executeToolCall} from "../tagAIAssistantService";

const current=()=>nav.isReady()?nav.getCurrentRoute():null;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const done=(message,extra={})=>({status:"done",message,...extra});
const fail=message=>({status:"error",message});
const uuid=value=>typeof value==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const clean=(v,n=120)=>typeof v==="string"?v.trim().slice(0,n):"";
const sellerRoute=r=>["SellerProfile","StorefrontEditor","BusinessMap","ServiceStudio","SellerChat"].includes(r);
const tabs=["Home","Feed","Chats","Account","Cart"];
const sensitive=["Auth","ResetPassword","ChangePassword","ChangeEmail","ForgotPassword","PaymentWebView","Payments","OrderSuccess"];
export function device({config,signal,ctx,user,cart,confirm,active}){
 const guard=()=>{if(signal.aborted||!active())throw Error("Cancelled")};
 async function wait(test){
  for(let i=0;i<32;i++){guard();if(test())return true;await sleep(80)}
  return false;
 }
 const controls=()=>{
  const r=current();
  if(!r||sensitive.includes(r.name)||!config.actions)return {};
  const registered=actionsFor(r.key);
  return Object.fromEntries(Object.entries(registered).filter(([,item])=>item&&!item.disabled&&(!item.navigation||config.canNavigate)&&(!(item.seller||sellerRoute(r.name))||config.seller)));
 };
 const surface=()=>{
   const route=current();
   return config.actions && route && !sensitive.includes(route.name) &&
     (!sellerRoute(route.name)||config.seller) && scrollFor(route.key);
 };
 const observe=()=>{
  const r=current(),p=r?.params;
  const id=({ProductDetail:p?.productId||p?.product?.id,ServiceDetail:p?.id,Store:p?.sellerId||p?.seller?.id})[r?.name];
  return {route:r?.name,scrollable:!!surface()?.ref?.current,id:uuid(id)?id:undefined,pages:Object.keys(config.pages),
  controls:Object.entries(controls()).slice(0,40).map(([key,x])=>({id:key,label:x.label,kind:x.kind||"tap",options:x.options?.slice(0,30)})),
  ...(config.cart?{cartCount:cart().itemCount}:{}),seller:config.seller};
 };
 async function navigate(route,params={},match=()=>true){
  if(!config.canNavigate||!route||sellerRoute(route)&&!config.seller)return fail("That page isn’t available for this account.");
  guard();
  if(tabs.includes(route))nav.navigate("Main",{screen:route});
  else nav.navigate(route,params);
  if(!await wait(()=>current()?.name===route&&match(current()?.params||{})))return fail("I couldn’t verify that the page opened.");
  return done("Opened "+route.replace(/([a-z])([A-Z])/g,"$1 $2")+".",{label:"Opened "+route});
 }
 const items=()=>cart().items.map((x,i)=>({line:i+1,title:x.product.title,quantity:x.quantity,size:x.size,color:x.color}));
 async function cartAction(name,a){
  const c=cart();
  if(!config.cart||!c.ready)return fail("Cart controls are unavailable.");
  if(user&&!c.cartId)return fail("Your cart isn’t ready yet.");
  const adding=name==="add_to_cart";
  const qty=Number(a.quantity??(adding?1:NaN));
  if(!Number.isInteger(qty)||qty<(adding?1:0)||qty>99)return fail("Choose a valid quantity up to 99.");
  const row=c.items[Number(a.line)-1];
  const id=adding?a.product_id:row?.product?.id;
  if(!uuid(id))return fail("Which item should I change?");
  const {data:p,error}=await supabase.from("express_products").select("*,seller_id!inner(id,name,is_active)").eq("id",id).eq("status","active").eq("seller_id.is_active",true).maybeSingle();
  if(error||!p)return fail("I couldn’t verify that product’s availability.");
  const variant=(values,value)=>{
    const options=Array.isArray(values)?values.map(x=>String(x?.name||x?.color||x?.value||x)):[];
    if(!options.length)return values?.length||value?undefined:null;
    return options.length===1&&!value?options[0]:options.find(x=>x.toLowerCase()===String(value).toLowerCase());
  };
  const size=adding?variant(p.sizes,a.size):row.size,color=adding?variant(p.colors,a.color):row.color;
  if(size===undefined||color===undefined){
    if(config.canNavigate)await navigate("ProductDetail",{productId:id},v=>v.productId===id);
    return fail("Please choose the available size and colour on the product page before adding it.");
  }
  const same=x=>x.product.id===id&&(x.size??null)===(size??null)&&(x.color??null)===(color??null);
  const previous=c.items.find(same)?.quantity||0;
  const next=adding?Number(previous)+qty:qty;
  if(next&&p.track_inventory!==false&&!p.allow_backorder&&Number(p.quantity)<next)return fail("There isn’t enough stock for that quantity.");
  const label=[p.title,size,color].filter(Boolean).join(" · ");
  const price=Number(p.price)*(1-Number(p.discount||0)/100);
  if(!await confirm((next?"Set quantity to "+next+" for ":"Remove ")+label+(next?" · GH₵"+(price*next).toFixed(2):"")+"?"))return fail("Cart unchanged.");
  guard();
  if(cart().cartId!==c.cartId||cart().items!==c.items)return fail("Your cart changed. Please review it first.");
  if(adding)await c.addToCart(p,qty,size,color);
  else if(qty===0)await c.removeFromCart(id,size,color,row.id);
  else await c.updateQuantity(id,qty,row.id);
  if(c.cartId){
    const {data,error}=await supabase.from("express_cart_items").select("product_id,quantity,size,color").eq("cart_id",c.cartId).eq("product_id",id);
    if(error||Number(data?.find(x=>same({...x,product:{id}}))?.quantity||0)!==next)return fail("I couldn’t verify the cart update. Please check your cart.");
  }else if(!await wait(()=>Number(cart().items.find(same)?.quantity||0)===next))return fail("Check your cart before trying again.");
  return done(next?"Cart updated · "+next+" × "+label:"Removed "+label+" from your cart.",{label:"Cart updated",stop:true});
 }
 async function records(kind){
  if(!config.personal||!user)return fail("Sign in and enable personal tools to see your activity.");
  const bookings=kind==="bookings";
  const {data,error}=await supabase.from(bookings?"express_service_bookings":"express_orders")
  .select(bookings?"id,title,status,starts_at,amount,fee_only,paid":"id,order_number,status,total,created_at,payment_status,vendor")
  .eq(bookings?"customer_id":"user_id",user.id).order("created_at",{ascending:false}).limit(8);
  if(error)return fail("I couldn’t load your "+kind+".");
  return done(data.length?"Here are your latest "+kind+".":"You have no "+kind+" yet.",{[kind]:data,label:"Checked "+kind,stop:true});
 }
 async function execute({name,args},groups,progress){
  guard();
  const a=args||{};
  if(name==="get_my_orders"||name==="get_my_bookings")return records(name.slice(7));
  if(name==="get_cart")return config.cart?done("Your cart has "+cart().itemCount+" items.",{detail:items().slice(0,15)}):fail("Cart controls are disabled.");
  if(["add_to_cart","update_cart"].includes(name))return cartAction(name,a);
  if(name==="open_result"){
   if(!["products","services","stores","bookings","orders"].includes(a.kind)||!groups[a.kind]?.some?.(x=>x.id===a.id)||!uuid(a.id))return fail("Please select a result from the list.");
   if(["orders","bookings"].includes(a.kind)&&(!user||!config.personal))return fail("Personal tools are unavailable.");
   if(a.kind==="bookings")return navigate("Bookings",{bookingId:a.id},p=>p.bookingId===a.id);
   if(a.kind==="orders"){
    const {data}=await supabase.from("express_orders").select("*").eq("user_id",user?.id).eq("id",a.id).maybeSingle();
    return data?navigate("OrderDetail",{order:data},p=>p.order?.id===a.id):fail("Order unavailable.");
   }
   return execute({name:{products:"navigate_to_product",stores:"navigate_to_store",services:"open_services"}[a.kind],args:{product_id:a.id,seller_id:a.id,service_id:a.id}},groups,progress);
  }
  if(name==="navigate_to_page"){
   if(!Object.hasOwn(config.pages,a.page))return fail("That page needs more information or isn’t available.");
   return navigate(config.pages[a.page]);
  }
  if(name==="navigate_to_product"&&uuid(a.product_id))return navigate("ProductDetail",{productId:a.product_id},p=>p.productId===a.product_id);
  if(name==="navigate_to_store"&&uuid(a.seller_id))return navigate("Store",{sellerId:a.seller_id},p=>p.sellerId===a.seller_id);
  if(name==="open_services"||name==="search_services"){
   if(a.bookings)return navigate("Bookings");
   if(a.service_id)return uuid(a.service_id)?navigate("ServiceDetail",{id:a.service_id},p=>p.id===a.service_id):fail("Choose an available service.");
   return navigate("Services",{query:clean(a.query),location:clean(a.location)});
  }
  if(name==="scroll"){
   const target=surface(),view=target?.ref?.current;
   if(!view||!["up","down","top","bottom"].includes(a.direction))return fail("I can’t scroll this screen.");
   const {y,height}=target.position.current;
   if(a.direction==="bottom"&&view.scrollToEnd)view.scrollToEnd({animated:true});
   else {
     const offset=a.direction==="top"?0:Math.max(0,y+height*(a.direction==="up"?-0.8:0.8));
     if(a.direction==="bottom")return fail("I can’t scroll to the end here.");
     if(view.scrollToOffset)view.scrollToOffset({offset,animated:true});
     else if(view.scrollTo)view.scrollTo({y:offset,animated:true});
     else return fail("I can’t scroll this screen.");
   }
   return await wait(()=>surface()===target&&target.position.current.y!==y)
     ?done("Scrolled "+a.direction+"."):fail("The page didn’t move.");
  }
  if(name==="go_back"){
   const key=current()?.key;
   return config.canNavigate&&goBack()&&await wait(()=>current()?.key!==key)?done("Went back."):fail("I couldn’t go back.");
  }
  if(name==="compare_results"){
   const kind=a.kind==="services"?"services":"products";
   const rows=groups[kind]?.filter(x=>!a.ids?.length||a.ids.includes(x.id)).slice(0,4)||[];
   return rows.length>1?done("Here’s a side-by-side comparison.",{comparison:kind,[kind]:rows,stop:true}):fail("Choose at least two results to compare.");
  }
  if(["get_app_state","list_screens","list_tap_targets","get_screen_info","read_screen","find_on_screen","read_form"].includes(name)){
    const state=observe();
    return done("You’re on "+state.route+".",{detail:state,label:"Checked screen"});
  }
  if(name==="wait_for")return await wait(()=>a.item_id?Object.hasOwn(controls(),a.item_id):Object.keys(controls()).length>0)?done("Screen ready."):fail("That control isn’t ready.");
  if(["tap_element","fill_field","select_option"].includes(name)){
   const key=clean(a.item_id);
   if(!config.actions||!await wait(()=>Object.hasOwn(controls(),key)))return fail("That control isn’t available on this screen.");
   const route=current().key,control=controls()[key];
   const kind={tap_element:"tap",fill_field:"field",select_option:"option"}[name];
   if((control.kind||"tap")!==kind)return fail("That control needs a different action.");
   const value=clean(a.value,1000);
   if(kind!=="tap"&&!value||control.options&&!control.options.includes(value))return fail("Choose one of the available options.");
   if(control.confirm||kind==="field"||config.confirm&&kind==="option"){
    if(!await confirm(control.label+(value?" · "+value:"")+"?"))return fail("Cancelled. No change made.");
   }
   guard();
   const live=controls()[key];
   if(current()?.key!==route||!live||live.label!==control.label||live.options&&!live.options.includes(value))return fail("The screen changed. Please try again.");
   const result=await live.run(value);
   if(result===false)return fail("The action didn’t complete.");
   if(control.check&&!await wait(()=>current()?.key===route&&control.check(actionsFor(route)[key],value)))return fail("I couldn’t verify the change.");
   return done(control.label+" · "+(control.check?"updated":"action requested")+".",{label:control.label,stop:!!control.stop});
  }
  if(["point_to_element","scroll_to","dismiss_overlay","filter_catalog","search_products","get_product_details","get_store_details","get_store_products","search_stores","get_product_reviews","get_store_reviews"].includes(name)){
    if(!config.actions&&!name.includes("search"))return fail("Screen actions are disabled.");
    if(name==="point_to_element"&&!ctx.getGroundingRef(a.element)?.current)return fail("That control isn’t visible.");
    const result=await executeToolCall({name,args:a},ctx);
    return {...result,message:result.message||result.note||result.label};
  }
  return fail("That action isn’t supported on this screen.");
 }
 return {observe,execute:async(call,groups,progress)=>{
 progress(({add_to_cart:"Checking stock…",open_services:"Opening services…",navigate_to_page:"Opening the page…",get_my_orders:"Checking orders…",get_my_bookings:"Checking bookings…"})[call.name]||"Checking "+call.name.replaceAll("_"," ")+"…");
 return execute(call,groups,progress);
 }};
}
