import {useCallback,useRef} from "react";
import {useFocusEffect,useRoute} from "@react-navigation/native";

// Only the focused instance of a screen can expose controls. Keep values out
// of the registry unless a screen explicitly opts in (e.g. available sizes).
const screens=new Map();
export function useAssistantActions(actions){
 const route=useRoute();
 const latest=useRef(actions);
 latest.current=actions;
 useFocusEffect(useCallback(()=>{
  screens.set(route.key,latest);
  return ()=>{if(screens.get(route.key)===latest)screens.delete(route.key)};
 },[route.key]));
}
export function actionsFor(key){return screens.get(key)?.current||{}}

export const aiField=(label,value,run,extra={})=>({label,kind:"field",value,run,check:(control,v)=>control?.value===v,...extra});
export const aiChoice=(label,value,run,options,extra={})=>aiField(label,value,run,{kind:"option",options,disabled:!options?.length,...extra});

const surfaces=new Map();
export const scrollFor=key=>surfaces.get(key);
export function useAssistantScroll(){
 const route=useRoute(),ref=useRef(null),position=useRef({y:0,height:500});
 useFocusEffect(useCallback(()=>{
   const surface={ref,position};
   surfaces.set(route.key,surface);
   return ()=>{if(surfaces.get(route.key)===surface)surfaces.delete(route.key)};
 },[route.key]));
 return {ref,scrollEventThrottle:32,onScroll:({nativeEvent:e})=>{
 position.current={y:e.contentOffset.y,height:e.layoutMeasurement.height};
 }};
}
