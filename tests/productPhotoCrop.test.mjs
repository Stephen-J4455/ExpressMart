import test from "node:test";
import assert from "node:assert/strict";
import { movePhotoCrop, initialPhotoCrop, getProductPhotoCrop, toPixelCrop } from "../src/utils/productPhotoCrop.js";

test("pinching keeps an off-center detail under the fingers", () => {
  const asset = {width:1200,height:800};
  const point = {x:100,y:150,distance:80};
  const next = movePhotoCrop(asset,initialPhotoCrop,point,{...point,distance:160},400);
  const rect = getProductPhotoCrop(asset,next);
  assert.equal(next.zoom,2);
  assert.equal(rect.originX + rect.width/4,400);
  assert.equal(rect.originY + rect.height*150/400,300);
});

test("drag and pinch stay inside portrait and landscape images", () => {
  for (const asset of [{width:731,height:1301},{width:1301,height:731}]) {
    for (const n of [-1,1]) {
      const next = movePhotoCrop(asset,initialPhotoCrop,{x:100,y:100,distance:10},
        {x:n*5000,y:n*5000,distance:200},300);
      assert.equal(next.zoom,4);
      const rect = toPixelCrop(getProductPhotoCrop(asset,next));
      assert.equal(rect.width,rect.height);
      assert.ok(rect.originX>=0 && rect.originY>=0);
      assert.ok(rect.originX+rect.width<=asset.width && rect.originY+rect.height<=asset.height);
    }
  }
});

test("zooming out stops at the centered full square", () => {
  const asset={width:800,height:800};
  const next=movePhotoCrop(asset,{x:.3,y:.4,zoom:3},{x:50,y:100,distance:180},{x:50,y:100,distance:20},400);
  assert.deepEqual(next,initialPhotoCrop);
});
