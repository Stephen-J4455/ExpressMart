import test from "node:test";
import assert from "node:assert/strict";
import { policy, quickPlan, references, runTurn } from "../src/services/tagai/agent.js";
import { assistantTools, rankProducts } from "../supabase/functions/ai-assistant/assistant.ts";

const products = [{id:"a",price:120,discount:25},{id:"b",price:95},{id:"c",price:105}];
const config = policy({}, "customer");
const run = options => runTurn({
  text:"Find gifts", history:[], signal:new AbortController().signal,
  observe:()=>({route:"TagAI"}), progress:()=>{}, config, ...options,
});

test("private activity stays on device, seller navigation is role limited", () => {
  assert.deepEqual(references({orders:[{id:1}],bookings:[{id:2}]}),{});
  assert.equal(config.pages.serviceStudio,undefined);
  assert.equal(policy({}, "seller").pages.serviceStudio,"ServiceStudio");
  assert.equal(policy('{"seller":false}', "seller").pages.serviceStudio,undefined);
  const tools = assistantTools([], {pages:["Cart"],scrollable:true, controls:[{kind:"tap",id:"x"}]},
    {personal:false,cart:false,actions:false,navigation:false});
  assert.deepEqual(tools.map(t=>t.function.name),["search_products","compare_results","get_app_state"]);
});

test("compare and open use displayed order and clarify ambiguous groups", () => {
  const groups={products,services:[{id:"s"}]};
  assert.ok(quickPlan("Compare these",groups,config).reply);
  assert.deepEqual(quickPlan("Compare the first two products",groups,config).toolCalls[0].args.ids,["a","b"]);
  assert.equal(quickPlan("Open the first service",groups,config).toolCalls[0].args.id,"s");
  assert.ok(quickPlan("Open the fourth product",groups,config).reply);
});

test("personal lookup does not need the remote planner",async()=>{
  const reply=await run({text:"Show my recent orders",execute:async({name})=>({
    status:"done",orders:[{id:1}],message:name,stop:true
  })});
  assert.equal(reply.reply,"get_my_orders");
  assert.equal(reply.orders[0].id,1);
});

test("resume retains filters, results and observations, executes one action",async()=>{
  let calls=0;
  const result=await run({
    plan:async state=>{
      if(!state.observations.length)return {resume:true,products:[...products,...products],filters:{maxPrice:100},
        toolCalls:[{name:"navigate_to_product"},{name:"add_to_cart"}]};
      assert.equal(state.remaining,4);
      assert.equal(state.filters.maxPrice,100);
      assert.equal(state.results.products[0].discount,25);
      assert.equal(state.observations[0].message,"Opened");
      return {reply:"Here you go"};
    },
    execute:async()=>{calls++;return {status:"done",message:"Opened"}}
  });
  assert.equal(result.products.length,3);
  assert.equal(calls,1);
  assert.equal(result.reply,"Here you go");
});

test("stop on rejected approval and suppress duplicate actions",async()=>{
  for(const status of ["done","error"]){
    let calls=0;
    const result=await run({
      plan:async()=>({resume:true,toolCalls:[{name:"fill_field",args:{value:"test"}}]}),
      execute:async()=>{calls++;return {status,message:"Checked"}}
    });
    assert.equal(calls,1);
    assert.equal(result.reply,"Checked");
  }
});

test("cancelled planning cannot trigger a device action",async()=>{
  const controller=new AbortController();
  let executed=false;
  await assert.rejects(run({
    signal:controller.signal,
    plan:async()=>{controller.abort();return {toolCalls:[{name:"update_cart"}]}},
    execute:async()=>{executed=true}
  }),/Cancelled/);
  assert.equal(executed,false);
});

test("budget and ordering use discounted prices and exclude sold out items",()=>{
  const rows=rankProducts([...products,{id:"sold",quantity:0,price:80}],
    {sort:"price_asc",maxPrice:100},()=>0);
  assert.deepEqual(rows.map(x=>x.id),["a","b"]);
});

import { catalogIntent, matchingProducts } from "../supabase/functions/ai-assistant/catalog.js";
test("brand phone searches exclude accessories and other brands before scoring",()=>{
  const category="Phones and Accessories";
  const rows=[
    {title:"Black Stem-Style Wireless Earbuds",tags:["phone accessories","headphones"],category},
    {title:"OnePlus 15 case",tags:["OnePlus","smartphone"],category},
    {title:"OPPO K15 Pro",tags:["smartphone"],category},
    {title:"OnePlus 15",tags:["OnePlus","smartphone"],category}
  ];
  for(const token of ["phone","phones","phenes","smartphones"]){
    const intent=catalogIntent(["oneplus",token]);
    assert.deepEqual(intent.lookup,["oneplus"]);
    assert.deepEqual(matchingProducts(rows,intent),[rows[3]]);
  }
  assert.deepEqual(matchingProducts(rows,catalogIntent(["phones"])),rows.slice(2));
  assert.deepEqual(matchingProducts(rows,catalogIntent(["pixel","phones"])),[]);
  assert.deepEqual(matchingProducts(rows,catalogIntent(["phone","accessories"])),[rows[0]]);
});

import { handsetLookup } from "../supabase/functions/ai-assistant/catalog.js";
test("explicit handset searches refresh results without overriding follow-up constraints",()=>{
  assert.equal(handsetLookup("Find OnePlus phones"),"OnePlus phones");
  assert.equal(handsetLookup("search for oneplus phenes"),"oneplus phones");
  for(const text of ["Find cheap phones","Show me Samsung phones under 500","Find OnePlus phone cases","Compare these phones"]){
    assert.equal(handsetLookup(text),null);
  }
});
