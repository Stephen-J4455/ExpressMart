// ── TagAI global state ────────────────────────────────────────────────
// Owns:
//   1. Chat state — messages (with generative-UI payloads), thinking state,
//      persistence to AsyncStorage.
//   2. The agent loop — plan → execute tools → append a rich assistant message.
//   3. Screen grounding — a registry of element refs (registered by screens via
//      useGrounding) plus the active overlay target consumed by
//      ScreenPointerOverlay mounted at the app root.
//   4. Screen index — a registry of on-screen items & scrollable surfaces so
//      the agent can `read_screen`, `find_on_screen`, `scroll`, and `scroll_to`
//      on demand (the "agent has eyes" capability).
//   5. Thinking trace — emits ordered thinking events that the chat UI
//      surfaces as a collapsible "Why I did this" panel.

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {useShop} from "./ShopContext";
import {useAuth} from "./AuthContext";
import {useCart} from "./CartContext";
import {policy,runTurn} from "../services/tagai/agent";
import {TagAIApproval} from "../components/tagai/TagAIResults";
import {device} from "../services/tagai/device";
import {navigationRef} from "../utils/navigationRef";
import { planTurn } from "../services/tagAIAssistantService";
import {
  takeScreenSnapshot,
  findItemsOnScreen,
} from "../services/screenScanner";
import { goBack as navigationGoBack } from "../utils/navigationRef";
import { cancelEdgeFunction, supabase } from "../lib/supabase";

const CHAT_STORAGE_KEY = "expressmart.tagai.chat";
const MAX_PERSISTED_MESSAGES = 60;

const TagAIAssistantContext = createContext();

export const useTagAIAssistant = () => {
  const ctx = useContext(TagAIAssistantContext);
  if (!ctx) {
    throw new Error(
      "useTagAIAssistant must be used within an TagAIAssistantProvider",
    );
  }
  return ctx;
};

const makeId = () =>
  `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const TagAIAssistantProvider = ({ children }) => {
  const {user}=useAuth();
  return <Session key={user?.id||"guest"}>{children}</Session>;
};
function Session({children}){
  const {user,profile}=useAuth();
  const {settings}=useShop();
  const cart=useCart();
  const metricsAvailable = useRef(true);
  const latestCart=useRef(cart);
  latestCart.current=cart;
  const config=useMemo(()=>policy(settings.ai_controls,profile?.role),[settings.ai_controls,profile?.role]);
  const storageKey=CHAT_STORAGE_KEY+"."+(user?.id||"guest");
  const [approval,ask]=useState(null);
  const [messages, setMessages] = useState([]);
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingTrail, setThinkingTrail] = useState([]);
  const [loaded, setLoaded] = useState(false);

  // ── Grounding state ──
  const [groundingTarget, setGroundingTarget] = useState(null); // { key, nonce, ... }
  // Registry of element refs by grounding key. Refs are stable React ref
  // objects registered by useGrounding(key) on the owning screens.
  const groundingRefs = useRef(new Map());

  // ── Screen index (the "agent has eyes" capability) ──
  // Map<itemId, { id, route, text, role, ref, meta }>
  const screenIndex = useRef(new Map());
  // Map<surfaceKey, surface API { scrollTo, scrollToOffset, scrollToIndex }>
  const scrollSurfaces = useRef(new Map());
  // Active route — screens call setActiveRoute('Home') on mount.
  const activeRouteRef = useRef(null);
  // Navigation history — tracks visited routes so the agent can offer
  // "back to previous" navigation beyond a single pop.
  const navigationHistoryRef = useRef([]);
  const MAX_NAV_HISTORY = 50;
  // App-state provider — set by App.js with helpers like getCartCount().
  const appStateProviderRef = useRef(null);
  // Tap-target registry. Screens register a callback under a stable item id
  // via useTapTarget. The agent's `tap_element` tool looks up the id and
  // fires the callback — same pattern as useGrounding, but for actions
  // (onPress) instead of ref measurement.
  // Map<itemId, { handler: () => void, screen?: string, label?: string }>
  const tapTargets = useRef(new Map());
  // Pending updates — buffered to be flushed into tapTargets in a useEffect
  // on the consumer side. We store them here as the latest version of
  // each handler and copy on register, so the latest closure is used.
  const tapTargetHandlers = useRef(new Map());

  // Load persisted chat once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setMessages(parsed);
        }
      } catch (e) {
        console.warn("[TagAI] failed to load chat:", e);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist chat on change (after initial load).
  useEffect(() => {
    if (!loaded) return;
    (async () => {
      try {
        await AsyncStorage.setItem(
          storageKey,
          JSON.stringify(messages.slice(-MAX_PERSISTED_MESSAGES).map(({image,orders,bookings,...rest})=>rest)),
        );
      } catch (e) {
        console.warn("[TagAI] failed to persist chat:", e);
      }
    })();
  }, [messages, loaded]);

  // ── Grounding registry API ──

  const registerGroundingElement = useCallback((key, ref) => {
    groundingRefs.current.set(key, ref);
  }, []);

  const unregisterGroundingElement = useCallback((key) => {
    groundingRefs.current.delete(key);
  }, []);

  const getGroundingRef = useCallback(
    (key) => groundingRefs.current.get(key),
    [],
  );

  /** Trigger the pointer overlay. `extra` may carry { label, hint, shape,
   * direction, size, coords } for free-form targets. `coords` lets the agent
   * point at an arbitrary {x, y, w, h} rectangle on screen — even with no
   * registered ref. */
  const pointTo = useCallback((key, extra = {}) => {
    setGroundingTarget((prev) => {
      // Re-trigger even if the same key is targeted twice in a row.
      if (prev?.key === key) {
        return {
          ...prev,
          nonce: (prev.nonce || 0) + 1,
          ...extra,
          label: extra.label ?? prev.label,
          hint: extra.hint ?? prev.hint,
        };
      }
      return { key, nonce: 0, ...extra };
    });
  }, []);

  const clearGrounding = useCallback(() => setGroundingTarget(null), []);

  // ── Screen-index API ──

  const registerScreenItem = useCallback((id, entry) => {
    if (!id) return;
    screenIndex.current.set(String(id), { id: String(id), ...(entry || {}) });
  }, []);

  const updateScreenItem = useCallback((id, patch) => {
    const k = String(id);
    const cur = screenIndex.current.get(k);
    if (!cur) return;
    screenIndex.current.set(k, { ...cur, ...(patch || {}) });
  }, []);

  const unregisterScreenItem = useCallback((id) => {
    if (!id) return;
    screenIndex.current.delete(String(id));
  }, []);

  const registerScrollSurface = useCallback((key, surface) => {
    if (!key) return;
    scrollSurfaces.current.set(String(key), surface);
  }, []);

  const unregisterScrollSurface = useCallback((key) => {
    if (!key) return;
    scrollSurfaces.current.delete(String(key));
  }, []);

  const getScrollSurface = useCallback(
    (key) => scrollSurfaces.current.get(key || activeRouteRef.current),
    [],
  );

  // ── Tap-target registry ──
  // The agent's `tap_element` tool calls into this. We keep the latest
  // handler closure in `tapTargetHandlers` (so the consumer's re-render
  // doesn't lose it) and the `tapTargets` Map stays in sync via a useEffect
  // inside the useTapTarget hook.
  const registerTapTarget = useCallback((id, handler, meta = {}) => {
    if (!id) return;
    const k = String(id);
    tapTargetHandlers.current.set(k, {
      handler: typeof handler === "function" ? handler : null,
      meta,
    });
    // Write-through so a tool call immediately after register works.
    tapTargets.current.set(k, {
      handler: typeof handler === "function" ? handler : null,
      meta,
      ...meta,
    });
  }, []);

  const unregisterTapTarget = useCallback((id) => {
    if (!id) return;
    const k = String(id);
    tapTargets.current.delete(k);
    tapTargetHandlers.current.delete(k);
  }, []);

  /**
   * Synchronously look up a tap target by id and invoke its handler.
   * Returns `{ ok, status, message }` so the tool caller can surface a
   * useful error if the id is unknown.
   */
  const invokeTapTarget = useCallback((id) => {
    if (!id) {
      return { ok: false, status: "error", message: "item_id is required." };
    }
    const k = String(id);
    const entry = tapTargets.current.get(k) || tapTargetHandlers.current.get(k);
    if (!entry || typeof entry.handler !== "function") {
      return {
        ok: false,
        status: "not_found",
        message: `No registered tap target with id "${id}".`,
      };
    }
    try {
      const result = entry.handler();
      // Allow async handlers.
      if (result && typeof result.then === "function") {
        return result
          .then((r) => ({ ok: true, status: "done", value: r }))
          .catch((e) => ({
            ok: false,
            status: "error",
            message: e?.message || String(e),
          }));
      }
      return { ok: true, status: "done" };
    } catch (e) {
      return {
        ok: false,
        status: "error",
        message: e?.message || String(e),
      };
    }
  }, []);

  /** Read-only introspection — for the model. */
  const listTapTargets = useCallback(() => {
    const out = [];
    for (const [id, entry] of tapTargets.current.entries()) {
      out.push({
        id,
        screen: entry?.meta?.screen || null,
        label: entry?.meta?.label || null,
      });
    }
    return out;
  }, []);

  const setActiveRoute = useCallback((route) => {
    activeRouteRef.current = route || null;
    // Record navigation history (dedupe consecutive duplicates).
    if (!route) return;
    const last = navigationHistoryRef.current[navigationHistoryRef.current.length - 1];
    if (last !== route) {
      navigationHistoryRef.current.push(route);
      if (navigationHistoryRef.current.length > MAX_NAV_HISTORY) {
        navigationHistoryRef.current = navigationHistoryRef.current.slice(-MAX_NAV_HISTORY);
      }
    }
  }, []);

  /** Return the navigation history (most recent last). */
  const getNavigationHistory = useCallback(() => [...navigationHistoryRef.current], []);

  const setAppStateProvider = useCallback((provider) => {
    appStateProviderRef.current =
      typeof provider === "function" ? provider : null;
  }, []);

  /** Synchronous snapshot of what's currently visible on the active route.
   * Used by the `read_screen` and `find_on_screen` tools. */
  const snapshotScreen = useCallback((opts = {}) => {
    return takeScreenSnapshot(screenIndex.current, {
      route: activeRouteRef.current,
      ...opts,
    });
  }, []);

  const findOnScreen = useCallback((query, opts = {}) => {
    return findItemsOnScreen(screenIndex.current, query, {
      route: activeRouteRef.current,
      ...opts,
    });
  }, []);

  const getAppState = useCallback(() => {
    const fn = appStateProviderRef.current;
    if (typeof fn === "function") {
      try {
        return { ok: true, route: activeRouteRef.current, ...fn() };
      } catch (e) {
        return { ok: false, error: e?.message || String(e) };
      }
    }
    return { ok: true, route: activeRouteRef.current };
  }, []);

  // ── Thinking trace ──
  // Each turn pushes ordered events into a ref-backed buffer; the chat
  // surface renders them after the assistant message lands. Cheap, doesn't
  // cause re-renders during the loop.
  const thinkingBuffer = useRef([]);
  const abortControllerRef = useRef(null);
  useEffect(()=>{
    const sync=()=>setActiveRoute(navigationRef.getCurrentRoute()?.name);
    const unsubscribe=navigationRef.addListener("state",sync);
    if(navigationRef.isReady())sync();
    return ()=>{unsubscribe();abortControllerRef.current?.abort()};
  },[setActiveRoute]);
  const pushThinking = useCallback((text) => {
    if (!text) return;
    const entry = { ts: Date.now(), text: String(text) };
    thinkingBuffer.current.push(entry);
    setThinkingTrail((prev) => [...prev.slice(-4), entry]);
  }, []);
  const drainThinking = useCallback(() => {
    const out = thinkingBuffer.current.slice();
    thinkingBuffer.current = [];
    setThinkingTrail([]);
    return out;
  }, []);

  // ── Chat / agent loop ──

  const appendMessage = useCallback((msg) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  /**
   * Send a user message and run the full agent loop:
   *   plan → execute tool calls sequentially → rich assistant message.
   *
   * `nav` is supplied by the assistant screen:
   *   { image, userProfile }
   */
  const sendMessage = useCallback(
    async (text, nav = {}) => {
      const trimmed = (text || "").trim();
      if ((!trimmed && !nav.image) || isThinking || abortControllerRef.current) return;

      // Cancel any in-flight request first.
      cancelEdgeFunction("ai-assistant");

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      appendMessage({
        id: makeId(),
        role: "user",
        text: trimmed || "Find me a similar product to this image.",
        image: nav.image || null,
        ts: Date.now(),
      });
      setIsThinking(true);
      // Reset thinking buffer for this turn.
      thinkingBuffer.current = [];
      setThinkingTrail([]);

      try {
        const signal=abortController.signal;
        const confirm=(description)=>new Promise(resolve=>{
          if(signal.aborted)return resolve(false);
          let settled=false;
          const finish=accepted=>{
            if(settled)return;
            settled=true;
            clearTimeout(timer);
            signal.removeEventListener("abort",cancel);
            ask(null);
            resolve(accepted);
          };
          const cancel=()=>finish(false);
          const timer=setTimeout(cancel,90000);
          signal.addEventListener("abort",cancel);
          ask({description,finish});
        });
        const adapter=device({
          user,config,signal,confirm,cart:()=>latestCart.current,
          active:()=>abortControllerRef.current===abortController,
          ctx:{pointTo,clearGrounding,snapshotScreen,findOnScreen,getAppState,getNavigationHistory,
            getGroundingRef,getScrollSurface,goBack:navigationGoBack},
        });
        const started = Date.now();
        const response=await runTurn({
          ...adapter,config,signal,text:trimmed,image:nav.image,history:messages,progress:pushThinking,
          plan:agent=>planTurn(trimmed,messages,nav.image,config.personal?nav.userProfile:null,
            {signal,agent:{...agent,filters:agent.filters??messages.slice().reverse().find(m=>m.filters)?.filters}}),
        });
        if(signal.aborted)return;
        const {reply,...payload}=response;
        appendMessage({...payload,id:makeId(),role:"assistant",text:reply,thinking:drainThinking(),ts:Date.now()});
        if (user && metricsAvailable.current && response.tools.length) {
          supabase.rpc("record_ai_turn", {
            elapsed: Date.now() - started,
            outcomes: response.tools.slice(0,20).map(({name,status})=>({name,ok:status==="done"})),
          }).then(({error}) => {
            if (error?.code === "PGRST202") metricsAvailable.current = false;
            else if (error) console.warn("AI metrics unavailable", error.code);
          }, () => {});
        }
      } catch (e) {
        if(abortController.signal.aborted)return;
        console.warn("[TagAI] turn failed:", e);
        pushThinking(
          "Hit a snag while planning — falling back to a safe reply.",
        );
        appendMessage({
          id: makeId(),
          role: "assistant",
          text: "Something went wrong on my side — mind trying that again?",
          tools: [],
          products: [],
          thinking: drainThinking(),
          ts: Date.now(),
        });
      } finally {
        setThinkingTrail([]);
        setIsThinking(false);
        abortControllerRef.current = null;
      }
    },
    [
      appendMessage,
      isThinking,
      pointTo,
      pushThinking,
      drainThinking,
      snapshotScreen,
      findOnScreen,
      getAppState,
      getNavigationHistory,
      cancelEdgeFunction,
      planTurn,
      messages, config, user, clearGrounding, getGroundingRef, getScrollSurface,
    ],
  );

  const clearChat = useCallback(() => {abortControllerRef.current?.abort();setMessages([])}, []);

  // Cancel in-flight AI request — defined before useMemo so it can be
  // referenced in the dependency array.
  const cancelRequest = useCallback(() => {
    cancelEdgeFunction("ai-assistant");
    abortControllerRef.current?.abort();
  }, [cancelEdgeFunction, abortControllerRef]);

  const openResult = useCallback(async (kind,id,groups) => {
    if (abortControllerRef.current) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsThinking(true);
    try {
      const adapter = device({user,config,signal:controller.signal,
        active:()=>abortControllerRef.current===controller});
      const result = await adapter.execute({name:"open_result",args:{kind,id}},groups,()=>{});
      if (!controller.signal.aborted && result.status==="error") {
        appendMessage({id:makeId(),role:"assistant",text:result.message,ts:Date.now()});
      }
    } catch {
      if (!controller.signal.aborted) appendMessage({id:makeId(),role:"assistant",text:"I couldn’t open that result. Please try again.",ts:Date.now()});
    } finally {
      abortControllerRef.current=null;
      setIsThinking(false);
    }
  },[user,config,appendMessage]);

  const value = useMemo(
    () => ({
      approval,
      openResult,
      messages,
      isThinking,
      thinkingTrail,
      sendMessage,
      clearChat,
      groundingTarget,
      pointTo,
      clearGrounding,
      registerGroundingElement,
      unregisterGroundingElement,
      getGroundingRef,
      // Screen index + scroll surface APIs (the "agent has eyes" capability)
      registerScreenItem,
      updateScreenItem,
      unregisterScreenItem,
      registerScrollSurface,
      unregisterScrollSurface,
      getScrollSurface,
      setActiveRoute,
      setAppStateProvider,
      snapshotScreen,
      findOnScreen,
      getAppState,
      getNavigationHistory,
      goBack: navigationGoBack,
      // Tap-target registry (the agent's `tap_element` tool)
      registerTapTarget,
      unregisterTapTarget,
      invokeTapTarget,
      listTapTargets,
      // Thinking trace
      pushThinking,
      cancelRequest,
    }),
    [
      approval,
      openResult,
      messages,
      isThinking,
      thinkingTrail,
      sendMessage,
      clearChat,
      groundingTarget,
      pointTo,
      clearGrounding,
      registerGroundingElement,
      unregisterGroundingElement,
      getGroundingRef,
      registerScreenItem,
      updateScreenItem,
      unregisterScreenItem,
      registerScrollSurface,
      unregisterScrollSurface,
      getScrollSurface,
      setActiveRoute,
      setAppStateProvider,
      snapshotScreen,
      findOnScreen,
      getAppState,
      getNavigationHistory,
      registerTapTarget,
      unregisterTapTarget,
      invokeTapTarget,
      listTapTargets,
      pushThinking,
      cancelRequest,
    ],
  );

  return (
    <TagAIAssistantContext.Provider value={value}>
      {children}
      <TagAIApproval approval={approval} />
    </TagAIAssistantContext.Provider>
  );
};
