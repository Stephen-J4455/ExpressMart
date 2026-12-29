import { useAssistantActions,useAssistantScroll,aiChoice } from "../hooks/useAssistantActions";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Alert,
  ActivityIndicator,
  Animated,
  Easing,
  Dimensions,
  Modal,
  TextInput,
  StatusBar,
  Platform,
  Linking,
} from "react-native";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Markdown from "react-native-markdown-display";
import { useCart } from "../context/CartContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useShop } from "../context/ShopContext";
import { useIsFocused } from "@react-navigation/native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import { useTheme } from "../context/ThemeContext";
import { useAppStyles } from "../hooks/useAppStyles";
import { AdRenderer } from "../components/AdBanner";
import { ProductCard } from "../components/ProductCard";
import { InlineAdProductCard } from "../components/InlineAdProductCard";
import { FlashSaleCountdown } from "../components/FlashSaleCountdown";
import { useAds } from "../context/AdsContext";
import { flashSaleService } from "../services/flashSaleService";
import { injectAdsIntoProducts } from "../utils/adPlacement";
import { getWhatsAppLinks, tryOpenWhatsAppLinks } from "../utils/whatsappLinks";
import { generateWebUrl, shareProduct } from "../utils/shareUtils";
import { trackEvent } from "../services/feedPersonalizationService";
import {
  fetchProductBySku,
  useDeepLinkProductHandler,
} from "../hooks/useDeepLinkProductHandler";
import { InstallAppBanner } from "../components/InstallAppBanner";
import { FeedVideo } from "../components/FeedVideo";
import { radius } from "../theme/colors";
import { R2_FOLDERS, resolveMediaUrl } from "../services/r2Storage";

const SELLER_BADGE_CONFIG = {
  verified: {
    label: "Verified Seller",
    icon: "checkmark-circle",
    color: "#10B981",
  },
  top_seller: { label: "Top Seller", icon: "trophy", color: "#F59E0B" },
  fast_shipping: { label: "Fast Shipping", icon: "flash", color: "#3B82F6" },
  eco_friendly: { label: "Eco Friendly", icon: "leaf", color: "#22C55E" },
  local: { label: "Local Business", icon: "location", color: "#8B5CF6" },
  trending: { label: "Trending", icon: "trending-up", color: "#EC4899" },
  premium: { label: "Premium", icon: "star", color: "#EAB308" },
};

const PRODUCT_BADGE_CONFIG = {
  // Exact badge IDs from Express-Seller
  free_shipping: { icon: "rocket", color: "#3B82F6", label: "Free Shipping" },
  flash_deal: { icon: "flash", color: "#EF4444", label: "Flash Deal" },
  new_arrival: {
    icon: "sparkles-outline",
    color: "#8B5CF6",
    label: "New Arrival",
  },
  bestseller: { icon: "trophy", color: "#F59E0B", label: "Bestseller" },
  limited_stock: {
    icon: "alert-circle",
    color: "#DC2626",
    label: "Limited Stock",
  },
  top_rated: { icon: "star", color: "#EAB308", label: "Top Rated" },
  featured: { icon: "star", color: "#22C55E", label: "Featured" },
};

const toBoolean = (value) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1" || normalized === "yes";
  }
  return false;
};

// Some legacy rows store colors as objects ({name, hex}) or JSON strings.
// Normalize to an array of plain name strings for rendering.
const normalizeColors = (raw) => {
  let list = raw;
  if (typeof list === "string") {
    try {
      const parsed = JSON.parse(list);
      list = Array.isArray(parsed) ? parsed : [list];
    } catch {
      list = list.split(",");
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((c) =>
      typeof c === "string" ? c : c?.name || c?.color || c?.value || null,
    )
    .filter((c) => typeof c === "string" && c.trim());
};

const REVIEW_STAR_COLOR = "#F97316";
const productImageUrl = (value) => resolveMediaUrl(value, R2_FOLDERS.PRODUCTS);

const ProductDetailImage = ({ imageUri, style, resizeMode = "cover" }) => {
  const uri = productImageUrl(imageUri);
  const [retryState, setRetryState] = useState({ uri, count: 0 });
  const retryCount = retryState.uri === uri ? retryState.count : 0;
  const retryTimerRef = useRef(null);

  useEffect(
    () => () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    },
    [uri],
  );

  return (
    <Image
      key={`${uri}:${retryCount}`}
      source={{ uri }}
      style={style}
      resizeMode={resizeMode}
      fadeDuration={0}
      onError={(error) => {
        if (retryCount === 0 && uri) {
          retryTimerRef.current = setTimeout(
            () => setRetryState({ uri, count: 1 }),
            300,
          );
          return;
        }
        console.warn(
          "[ProductDetail] Failed to load product image:",
          error?.nativeEvent?.error || uri,
        );
      }}
    />
  );
};

export const ProductDetailScreen = ({ route, navigation }) => {
  const { colors: themeColors } = useTheme();
  const styles = useAppStyles((c) => buildProductDetailStyles(c));
  const markdownStyles = useAppStyles((c) =>
    buildProductDetailMarkdownStyles(c),
  );
  // When opened via a universal link (https://tagitshop.online/product/:id)
  // only `productId` is present; otherwise a full `product` object is passed.
  // SKU deep links (tagit://product/[sku], /p/[sku]) pass `sku` + optional
  // `action` (e.g. add_to_cart) instead of a product id.
  const {
    product: initialProduct,
    productId: deepLinkProductId,
    sku: deepLinkSku,
    action: deepLinkAction,
  } = route.params || {};
  const productId = deepLinkProductId || initialProduct?.id;
  const [loadingDeepLink, setLoadingDeepLink] = useState(
    !!(deepLinkProductId || deepLinkSku) && !initialProduct,
  );
  const insets = useSafeAreaInsets();
  const { addToCart } = useCart();
  const { user } = useAuth();
  const toast = useToast();
  const { refresh: refreshShop } = useShop();
  const { fetchAdsByPlacement } = useAds();
  const [product, setProduct] = useState(() =>
    initialProduct
      ? {
          ...initialProduct,
          seller: initialProduct.seller || initialProduct.seller_id || null,
        }
      : null,
  );
  const isFocused = useIsFocused();
  const reduceMotion = useReducedMotion();
  const chatPulse = useRef(new Animated.Value(0)).current;
  const chatProductId = product?.seller ? product.id : null;

  useEffect(() => {
    chatPulse.setValue(0);
    if (!isFocused || reduceMotion || !chatProductId) return;

    const animation = Animated.loop(
      Animated.timing(chatPulse, {
        toValue: 1,
        duration: 1850,
        easing: Easing.linear,
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    );
    animation.start();

    return () => animation.stop();
  }, [chatProductId, chatPulse, isFocused, reduceMotion]);

  const chatIconPulseStyle = useMemo(
    () => ({
      transform: [{
        scale: chatPulse.interpolate({
          inputRange: [0, 0.14, 0.24, 0.39, 1],
          outputRange: [1, 1, 1.28, 1, 1],
        }),
      }],
    }),
    [chatPulse],
  );
  const chatWaveStyles = useMemo(
    () => [0.12, 0.26].map((start) => {
      const inputRange = [start, start + 0.06, start + 0.43];
      return {
        opacity: chatPulse.interpolate({
          inputRange,
          outputRange: [0, 0.9, 0],
          extrapolate: "clamp",
        }),
        transform: [{
          scale: chatPulse.interpolate({
            inputRange,
            outputRange: [0.4, 0.85, 3.2],
            extrapolate: "clamp",
          }),
        }],
      };
    }),
    [chatPulse],
  );

  const renderMessageIcon = (name, size, color) => (
    <View pointerEvents="none" style={[styles.messageIcon, { width: size, height: size }]}>
      <Animated.View
        style={[styles.messageIconLayer, styles.messageGlyph, chatIconPulseStyle]}
      >
        <Ionicons name={name} size={size} color={color} />
      </Animated.View>
      {chatWaveStyles.map((wave, index) => (
        <Animated.View
          key={index}
          style={[
            styles.messageIconLayer,
            styles.chatPulseRing,
            { borderRadius: size / 2, borderColor: color },
            wave,
          ]}
        />
      ))}
    </View>
  );

  const [productAds, setProductAds] = useState([]);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [reviews, setReviews] = useState([]);
  const [reviewCount, setReviewCount] = useState(0);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [userHasReviewed, setUserHasReviewed] = useState(false);
  const [userReview, setUserReview] = useState(null);
  const [reviewComments, setReviewComments] = useState({});
  const [editingReview, setEditingReview] = useState(false);
  const [commentInputs, setCommentInputs] = useState({});
  const [submittingComment, setSubmittingComment] = useState({});
  const [showVariantModal, setShowVariantModal] = useState(false);
  const [selectedColor, setSelectedColor] = useState(null);
  const [selectedSize, setSelectedSize] = useState(null);
  const [flashSale, setFlashSale] = useState(null);
  const [loadingFlashSale, setLoadingFlashSale] = useState(true);
  const [showImagePreview, setShowImagePreview] = useState(false);
  const [previewImageIndex, setPreviewImageIndex] = useState(0);
  const [videoMuted, setVideoMuted] = useState(true);
  const [expandedReviews, setExpandedReviews] = useState({});
  const [similarProducts, setSimilarProducts] = useState([]);
  const [loadingSimilarProducts, setLoadingSimilarProducts] = useState(false);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [canExpandDetails, setCanExpandDetails] = useState(false);
  const previewScrollRef = useRef(null);
  const heroScrollRef = useRef(null);

  // Deep-link cart hand-off (?action=add_to_cart). Resolves SKU links, adds to
  // cart once details are loaded, and navigates to Cart. Dedup-guarded.
  const { resolvingSku: resolvingSkuLink } = useDeepLinkProductHandler({
    product,
    skuParam: deepLinkSku || null,
    actionParam: deepLinkAction || null,
    loading: loadingDeepLink,
    addToCart,
    navigation,
    toast,
  });

  const screenWidth = Dimensions.get("window").width;
  const productImages =
    product?.thumbnails && product.thumbnails.length > 0
      ? product.thumbnails
      : product?.thumbnail
        ? [product.thumbnail]
        : [];
  const productVideoUri = product?.video_url || product?.video_hls_url;
  const resolvedProductVideoUri = productVideoUri
    ? resolveMediaUrl(productVideoUri, R2_FOLDERS.PRODUCTS)
    : null;
  const mediaItems = useMemo(() => {
    const items = productImages.map((imageUri, index) => ({
      id: `image-${index}`,
      type: "image",
      uri: imageUri,
    }));
    if (resolvedProductVideoUri) {
      items.push({
        id: "video",
        type: "video",
        uri: resolvedProductVideoUri,
      });
    }
    return items;
  }, [productImages, resolvedProductVideoUri]);
  const thumbnailItems = useMemo(() => {
    const items = productImages.map((imageUri, index) => ({
      id: `thumb-image-${index}`,
      type: "image",
      uri: imageUri,
    }));
    if (resolvedProductVideoUri) {
      items.push({
        id: "thumb-video",
        type: "video",
        uri: resolvedProductVideoUri,
        previewImageUri: productImages[0] || product?.thumbnail,
      });
    }
    return items;
  }, [productImages, resolvedProductVideoUri, product?.thumbnail]);
  const previewMediaItems = useMemo(() => {
    const items = productImages.map((imageUri, index) => ({
      id: `preview-image-${index}`,
      type: "image",
      uri: imageUri,
    }));
    if (resolvedProductVideoUri) {
      items.push({
        id: "preview-video",
        type: "video",
        uri: resolvedProductVideoUri,
      });
    }
    return items;
  }, [productImages, resolvedProductVideoUri]);
  const mediaCount = mediaItems.length;

  // Check if product has active flash sale
  const hasFlashSale = !!flashSale && new Date(flashSale.end_time) > new Date();
  const hasInventoryValue =
    product?.quantity != null ||
    product?.stock != null ||
    product?.stock_quantity != null;
  const availableStock = Number(
    product?.quantity ?? product?.stock ?? product?.stock_quantity ?? 0,
  );
  const allowsBackorder = toBoolean(product?.allow_backorder);
  const isPreorder = toBoolean(product?.is_preorder);
  const isOutOfStock =
    !isPreorder && hasInventoryValue && availableStock <= 0 && !allowsBackorder;
  const originalDisplayPrice = Number(
    hasFlashSale
      ? flashSale?.original_price || product?.price || 0
      : product?.price || 0,
  );
  const currentDisplayPrice = Number(
    hasFlashSale
      ? flashSale?.flash_price || product?.price || 0
      : product?.discount > 0
        ? (product?.price || 0) * (1 - product.discount / 100)
        : product?.price || 0,
  );
  const savingsAmount = Math.max(0, originalDisplayPrice - currentDisplayPrice);

  // Format price as Ghana Cedis
  const formatPrice = (price, discount = 0) => {
    // If there's an active flash sale, use flash sale price
    if (hasFlashSale) {
      return `GH₵${Number(flashSale.flash_price || 0).toLocaleString()}`;
    }
    const discountedPrice = discount > 0 ? price * (1 - discount / 100) : price;
    return `GH₵${Number(discountedPrice || 0).toLocaleString()}`;
  };

  // Refresh product data from database
  const refreshProductData = async () => {
    if (!supabase || !product?.id) return;
    try {
      const { data, error } = await supabase
        .from("express_products")
        .select("*, seller_id(id,name,avatar,rating,total_ratings,badges,social_whatsapp)")
        .eq("id", product.id)
        .single();

      if (error) throw error;
      if (data) {
        // Map the seller_id to seller property
        setProduct((prev) => ({
          ...prev,
          ...data,
          seller: data.seller_id,
          quantity:
            data.quantity ??
            data.stock ??
            data.stock_quantity ??
            prev?.quantity ??
            prev?.stock ??
            prev?.stock_quantity,
          stock:
            data.stock ??
            data.quantity ??
            data.stock_quantity ??
            prev?.stock ??
            prev?.quantity ??
            prev?.stock_quantity,
          allow_backorder: data.allow_backorder ?? prev?.allow_backorder,
        }));
      }
    } catch (err) {
      console.error("Error refreshing product data:", err);
    }
  };

  // Check if product is wishlisted
  useEffect(() => {
    // Refresh product data to ensure we have seller information
    refreshProductData();
  }, []);

  // When the screen is opened via a universal link, only the productId is
  // available. Fetch the full product record so the screen can render.
  useEffect(() => {
    if (initialProduct || (!productId && !deepLinkSku)) return;
    if (!supabase) {
      setLoadingDeepLink(false);
      return;
    }
    let mounted = true;
    const loadByDeepLink = async () => {
      setLoadingDeepLink(true);
      try {
        if (deepLinkSku) {
          const skuProduct = await fetchProductBySku(deepLinkSku);
          if (!skuProduct) throw new Error("Product not found for SKU link");
          if (mounted) setProduct(skuProduct);
        } else {
          const { data, error } = await supabase
            .from("express_products")
            .select("*, seller_id(id,name,avatar,rating,total_ratings,badges,social_whatsapp)")
            .eq("id", productId)
            .single();
          if (error) throw error;
          if (mounted && data) {
            setProduct({
              ...data,
              seller: data.seller_id,
              quantity: data.quantity ?? data.stock ?? data.stock_quantity ?? 0,
              stock: data.stock ?? data.quantity ?? data.stock_quantity ?? 0,
            });
          }
        }
      } catch (err) {
        console.error("Error loading product from deep link:", err);
      } finally {
        if (mounted) setLoadingDeepLink(false);
      }
    };
    loadByDeepLink();
    return () => {
      mounted = false;
    };
  }, [deepLinkSku, initialProduct, productId]);

  // Check if product is wishlisted
  useEffect(() => {
    const checkWishlist = async () => {
      if (!user || !supabase || !product?.id) return;
      const { data } = await supabase
        .from("express_wishlists")
        .select("id")
        .eq("user_id", user.id)
        .eq("product_id", product.id)
        .single();
      setIsWishlisted(!!data);
    };
    checkWishlist();
  }, [user, product?.id]);

  // Personalization: log a `view` event once per product detail open.
  // tagClick-style signals for product views are the most common signal
  // in the user's interest vector, so we attach the same metadata we'd
  // attach for a like (product + category + seller + tags).
  useEffect(() => {
    if (!user || !product?.id) return;
    const tags = Array.isArray(product.tags) ? product.tags : [];
    trackEvent("view", {
      productId: product.id,
      categoryId: product.category_id || undefined,
      category: product.category || undefined,
      sellerId:
        product.seller?.id ||
        (typeof product.seller_id === "string" ? product.seller_id : undefined),
      // One view event can't carry multiple tags, so we let the scorer
      // pick up the per-product signal via the product row's `tags` array
      // at re-rank time. The first tag is sent as `metadata` for debugging.
      metadata: { tags: tags.slice(0, 4) },
    });
  }, [
    user,
    product?.id,
    product?.category_id,
    product?.category,
    product?.seller?.id,
    product?.seller_id,
  ]);

  // Fetch reviews
  useEffect(() => {
    const fetchReviews = async () => {
      if (!supabase || !product?.id) return;

      // First, get approved reviews
      const { data: approvedReviews, count } = await supabase
        .from("express_reviews")
        .select("*", { count: "exact" })
        .eq("product_id", product.id)
        .eq("is_approved", true)
        .order("created_at", { ascending: false })
        .limit(5);

      let allReviews = approvedReviews || [];
      setReviewCount(count || 0);

      // Check if user has already reviewed
      if (user) {
        const userReview = approvedReviews?.find(
          (review) => review.user_id === user.id,
        );
        setUserHasReviewed(!!userReview);
        setUserReview(userReview);
      }

      setReviews(approvedReviews || []);

      // Fetch comments for each review
      if (approvedReviews && approvedReviews.length > 0) {
        const commentsData = {};
        for (const review of approvedReviews) {
          const { data: comments } = await supabase
            .from("express_review_comments")
            .select("*")
            .eq("review_id", review.id)
            .eq("is_approved", true)
            .order("created_at", { ascending: true });
          commentsData[review.id] = comments || [];
        }
        setReviewComments(commentsData);
      }
    };
    fetchReviews();
  }, [product?.id, user]);

  // Fetch flash sale data for this product
  useEffect(() => {
    const fetchFlashSale = async () => {
      if (!product?.id) {
        setLoadingFlashSale(false);
        return;
      }
      setLoadingFlashSale(true);
      const result = await flashSaleService.getProductFlashSale(product.id);
      if (result.success && result.data) {
        setFlashSale(result.data);
      }
      setLoadingFlashSale(false);
    };
    fetchFlashSale();
  }, [product?.id]);

  useEffect(() => {
    fetchAdsByPlacement("product_detail").then((ads) =>
      setProductAds(ads || []),
    );
  }, [fetchAdsByPlacement]);

  const productTagList = useMemo(() => {
    const rawTags = product?.tags;
    let tags = [];

    if (Array.isArray(rawTags)) {
      tags = rawTags;
    } else if (typeof rawTags === "string") {
      try {
        const parsed = JSON.parse(rawTags);
        if (Array.isArray(parsed)) {
          tags = parsed;
        } else {
          tags = rawTags.split(",");
        }
      } catch {
        tags = rawTags.split(",");
      }
    }

    return tags.map((tag) => String(tag || "").trim()).filter(Boolean);
  }, [product?.tags]);

  const productDetailsText = useMemo(() => {
    const baseDescription = String(
      product?.description ||
        `High-quality product from ${product?.vendor}. Category: ${product?.category}. Perfect for your needs with excellent features and durability.`,
    ).trim();

    const extraBits = [];
    if (product?.category) {
      extraBits.push(`Category: ${product.category}.`);
    }
    if (product?.weight) {
      extraBits.push(
        `Weight: ${product.weight} ${product.weight_unit || "kg"}.`,
      );
    }
    if (Array.isArray(product?.sizes) && product.sizes.length > 0) {
      extraBits.push(`Available sizes: ${product.sizes.join(", ")}.`);
    }
    const normalizedColors = normalizeColors(product?.colors);
    if (normalizedColors.length > 0) {
      extraBits.push(`Available colors: ${normalizedColors.join(", ")}.`);
    }
    if (Array.isArray(productTagList) && productTagList.length > 0) {
      extraBits.push(`Popular tags: ${productTagList.join(", ")}.`);
    }
    if (
      product?.specifications &&
      typeof product.specifications === "object" &&
      Object.keys(product.specifications).length > 0
    ) {
      const specsPreview = Object.entries(product.specifications)
        .slice(0, 4)
        .map(([key, value]) => `${key}: ${value}`)
        .join(" • ");
      if (specsPreview) {
        extraBits.push(`Key specifications: ${specsPreview}.`);
      }
    }
    extraBits.push(
      "Review the specifications, available options, and customer feedback to confirm this product fits your needs before checkout.",
    );

    return [baseDescription, ...extraBits].join("\n\n");
  }, [
    product?.description,
    product?.vendor,
    product?.category,
    product?.weight,
    product?.weight_unit,
    product?.sizes,
    product?.colors,
    product?.specifications,
    productTagList,
  ]);

  const similarInlineAds = useMemo(
    () =>
      (productAds || []).filter((ad) => {
        const style = String(ad?.style || "").toLowerCase();
        return style === "card" || style === "inline" || style === "";
      }),
    [productAds],
  );

  const similarFeedItems = useMemo(
    () =>
      injectAdsIntoProducts({
        products: similarProducts,
        ads: similarInlineAds,
        seed: `similar-products-${product?.id}-${similarProducts.length}`,
        minInterval: 3,
        maxInterval: 5,
        maxAds: 2,
      }),
    [product?.id, similarProducts, similarInlineAds],
  );

  useEffect(() => {
    setIsDetailsExpanded(false);
    const estimatedCharsPerLine = 58;
    setCanExpandDetails(productDetailsText.length > estimatedCharsPerLine * 5);
  }, [product?.id, productDetailsText]);

  const mapSimilarProduct = useCallback((item) => {
    const seller = item?.seller_id || item?.seller || null;
    return {
      id: item.id,
      title: item.title,
      vendor: item.vendor,
      price: Number(item.price || 0),
      rating: Number(item.rating || 0),
      badges: item.badges || [],
      thumbnail: item.thumbnail,
      thumbnails: item.thumbnails || [],
      category: item.category,
      description: item.description,
      discount: item.discount || 0,
      quantity: item.quantity ?? item.stock ?? item.stock_quantity ?? 0,
      stock: item.stock ?? item.quantity ?? item.stock_quantity ?? 0,
      allow_backorder: item.allow_backorder || false,
      is_preorder: item.is_preorder || false,
      colors: item.colors || [],
      sizes: item.sizes || [],
      specifications: item.specifications || null,
      tags: item.tags || [],
      weight: item.weight || null,
      weight_unit: item.weight_unit || null,
      sku: item.sku || null,
      barcode: item.barcode || null,
      seller,
    };
  }, []);

  useEffect(() => {
    const fetchSimilarProducts = async () => {
      if (!supabase || !product?.id) return;
      setLoadingSimilarProducts(true);
      try {
        let similar = [];

        if (productTagList.length > 0) {
          const { data: tagData, error: tagError } = await supabase
            .from("express_products")
            .select("*, seller_id(id,name,avatar,rating,total_ratings,badges,social_whatsapp)")
            .eq("status", "active")
            .neq("id", product.id)
            .overlaps("tags", productTagList)
            .order("created_at", { ascending: false })
            .limit(8);

          if (tagError) {
            console.warn("Tag-based similar query failed:", tagError.message);
          } else {
            similar = tagData || [];
          }
        }

        if (similar.length === 0 && product?.category) {
          const { data: categoryData, error: categoryError } = await supabase
            .from("express_products")
            .select("*, seller_id(id,name,avatar,rating,total_ratings,badges,social_whatsapp)")
            .eq("status", "active")
            .neq("id", product.id)
            .eq("category", product.category)
            .order("created_at", { ascending: false })
            .limit(8);

          if (categoryError) throw categoryError;
          similar = categoryData || [];
        }

        setSimilarProducts(similar.map(mapSimilarProduct));
      } catch (err) {
        console.error("Error fetching similar products:", err);
        setSimilarProducts([]);
      } finally {
        setLoadingSimilarProducts(false);
      }
    };

    fetchSimilarProducts();
  }, [mapSimilarProduct, product?.id, product?.category, productTagList]);

  const toggleWishlist = useCallback(async () => {
    if (!user) {
      Alert.alert(
        "Sign In Required",
        "Please sign in to add items to your wishlist",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Sign In",
            onPress: () =>
              navigation.navigate("Auth", {
                redirectTo: "ProductDetail",
                redirectParams: route?.params,
              }),
          },
        ],
      );
      return;
    }
    if (!supabase) return;

    setWishlistLoading(true);
    try {
      if (isWishlisted) {
        await supabase
          .from("express_wishlists")
          .delete()
          .eq("user_id", user.id)
          .eq("product_id", product.id);
        setIsWishlisted(false);
        // Personalization signal: unlike a product.
        trackEvent("unlike", {
          productId: product.id,
          categoryId: product.category_id || undefined,
          category: product.category || undefined,
          sellerId:
            product.seller?.id ||
            (typeof product.seller_id === "string"
              ? product.seller_id
              : undefined),
        });
      } else {
        await supabase.from("express_wishlists").insert({
          user_id: user.id,
          product_id: product.id,
        });
        setIsWishlisted(true);
        // Personalization signal: like a product. This is the strongest
        // product-level signal in the interest vector (weight 5).
        trackEvent("like", {
          productId: product.id,
          categoryId: product.category_id || undefined,
          category: product.category || undefined,
          sellerId:
            product.seller?.id ||
            (typeof product.seller_id === "string"
              ? product.seller_id
              : undefined),
        });
      }
    } catch (err) {
      toast.error("Error", err.message);
    } finally {
      setWishlistLoading(false);
    }
  }, [
    user,
    isWishlisted,
    product?.id,
    product?.category_id,
    product?.category,
    product?.seller?.id,
    product?.seller_id,
    navigation,
    toast,
  ]);

  const submitReview = async () => {
    if (!user) {
      Alert.alert("Sign In Required", "Please sign in to submit a review", [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign In",
          onPress: () =>
            navigation.navigate("Auth", {
              redirectTo: "ProductDetail",
              redirectParams: route?.params,
            }),
        },
      ]);
      return;
    }
    if (!supabase) return;

    if (!reviewComment.trim()) {
      toast.error("Error", "Please enter a review comment");
      return;
    }

    setSubmittingReview(true);
    try {
      let result;
      if (editingReview && userReview) {
        // Update existing review
        result = await supabase
          .from("express_reviews")
          .update({
            rating: reviewRating,
            comment: reviewComment.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", userReview.id)
          .select()
          .single();
      } else {
        // Create new review
        result = await supabase
          .from("express_reviews")
          .insert({
            product_id: product.id,
            user_id: user.id,
            rating: reviewRating,
            comment: reviewComment.trim(),
            is_approved: true, // Auto-approve reviews
          })
          .select()
          .single();
      }

      const { data, error } = result;
      if (error) throw error;

      toast.success(
        editingReview ? "Review Updated" : "Review Submitted",
        editingReview
          ? "Your review has been updated successfully"
          : "Your review has been published successfully",
      );
      setShowReviewModal(false);
      setReviewComment("");
      setReviewRating(5);
      setEditingReview(false);
      setUserHasReviewed(true);
      setUserReview(data);

      // Refresh reviews
      const { data: newReviews, count } = await supabase
        .from("express_reviews")
        .select("*", { count: "exact" })
        .eq("product_id", product.id)
        .eq("is_approved", true)
        .order("created_at", { ascending: false })
        .limit(5);
      setReviews(newReviews || []);
      setReviewCount(count || 0);

      // Update user review status
      if (user) {
        const userReview = newReviews?.find(
          (review) => review.user_id === user.id,
        );
        setUserHasReviewed(!!userReview);
        setUserReview(userReview);
      }

      // Refresh product data to get updated rating
      await refreshProductData();

      // Refresh shop context to update product lists
      refreshShop();
    } catch (err) {
      toast.error("Error", err.message);
    } finally {
      setSubmittingReview(false);
    }
  };

  const submitComment = async (reviewId) => {
    if (!user) {
      Alert.alert("Sign In Required", "Please sign in to add a comment", [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign In",
          onPress: () =>
            navigation.navigate("Auth", {
              redirectTo: "ProductDetail",
              redirectParams: route?.params,
            }),
        },
      ]);
      return;
    }
    if (!supabase) return;

    const commentText = commentInputs[reviewId]?.trim();
    if (!commentText) {
      toast.error("Error", "Please enter a comment");
      return;
    }

    setSubmittingComment((prev) => ({ ...prev, [reviewId]: true }));
    try {
      const { data, error } = await supabase
        .from("express_review_comments")
        .insert({
          review_id: reviewId,
          user_id: user.id,
          comment: commentText,
          is_approved: true, // Comments can be auto-approved
        })
        .select()
        .single();

      if (error) throw error;

      // Update local state
      setReviewComments((prev) => ({
        ...prev,
        [reviewId]: [...(prev[reviewId] || []), data],
      }));

      // Clear input
      setCommentInputs((prev) => ({ ...prev, [reviewId]: "" }));
    } catch (err) {
      toast.error("Error", err.message);
    } finally {
      setSubmittingComment((prev) => ({ ...prev, [reviewId]: false }));
    }
  };

  const editReview = () => {
    if (!userReview) return;
    setReviewRating(userReview.rating);
    setReviewComment(userReview.comment || "");
    setEditingReview(true);
    setShowReviewModal(true);
  };

  const whatsAppOptions = { native: Platform.OS !== "web" };
  const sellerWhatsApp = product?.seller?.social_whatsapp;
  const hasSellerWhatsApp = getWhatsAppLinks(sellerWhatsApp, whatsAppOptions).length > 0;
  const sellerMessageColor = hasSellerWhatsApp ? "#168653" : themeColors.primary;

  const handleSellerWhatsApp = async () => {
    const productUrl = generateWebUrl("product", product.id);
    const text = [product.title, productUrl].filter(Boolean).join("\n");
    const links = getWhatsAppLinks(sellerWhatsApp, { ...whatsAppOptions, text });
    if (links.some((link) => /^https?:\/\/wa\.me\/message\//i.test(link))) {
      // Business short links can use the seller's preset message instead.
      const copyLink = Clipboard.setStringAsync(productUrl)
        .then((copied) => {
          if (copied) toast.info("Product link copied", "Paste it if the WhatsApp draft omits it.");
        })
        .catch(() => {});
      if (Platform.OS !== "web") await copyLink;
    }

    if (!(await tryOpenWhatsAppLinks(links, (link) => Linking.openURL(link)))) {
      toast.error("Unable to open WhatsApp");
    }
  };

  const handleChatWithSeller = () => {
    if (!user) {
      toast.info("Sign in required", "Please sign in to chat with the seller");
      navigation.navigate("Auth", {
        redirectTo: "ProductDetail",
        redirectParams: route?.params,
      });
      return;
    }
    if (!product.seller) {
      toast.error("Unavailable", "Seller information not available");
      return;
    }
    navigation.navigate("Chat", {
      seller: product.seller,
      product: {
        id: product.id,
        title: product.title,
        price: product.price,
        discount: product.discount,
        image: product.thumbnails?.[0] || null,
      },
    });
  };

  const handleShareProduct = async () => {
    try {
      const result = await shareProduct(product.id, product.title);
      if (result.success) {
        toast.success("Product shared!", "Share link copied to clipboard");
      } else {
        toast.error("Failed to share", result.error || "Please try again");
      }
    } catch (error) {
      toast.error("Error", "Failed to share product");
      console.error("Error sharing product:", error);
    }
  };

  const handleAddToCart = () => {
    if (!user) {
      toast.info("Login required", "Please sign in to add items to your cart");
      navigation.navigate("Auth", {
        redirectTo: "ProductDetail",
        redirectParams: route?.params,
      });
      return;
    }

    if (isOutOfStock) {
      toast.error("Out of Stock", "This product is currently unavailable");
      return;
    }

    const productColors = normalizeColors(product.colors);
    const hasMultipleColors = productColors.length > 1;
    const hasMultipleSizes = product.sizes && product.sizes.length > 1;

    if (hasMultipleColors || hasMultipleSizes) {
      // Reset selections and show modal
      setSelectedColor(hasMultipleColors ? null : productColors[0] || null);
      setSelectedSize(hasMultipleSizes ? null : product.sizes?.[0] || null);
      setShowVariantModal(true);
    } else {
      // Add directly with available options
      addToCart(
        product,
        1,
        product.sizes?.[0] || null,
        productColors[0] || null,
        hasFlashSale ? flashSale.flash_price : null,
      );
      toast.success(
        "Added to Cart",
        `${product.title} has been added to your cart`,
      );
    }
  };

  const handleConfirmAddToCart = () => {
    if (!user) {
      setShowVariantModal(false);
      toast.info("Login required", "Please sign in to add items to your cart");
      navigation.navigate("Auth", {
        redirectTo: "ProductDetail",
        redirectParams: route?.params,
      });
      return;
    }

    if (isOutOfStock) {
      toast.error("Out of Stock", "This product is currently unavailable");
      setShowVariantModal(false);
      return;
    }

    if (
      (product.colors && product.colors.length > 1 && !selectedColor) ||
      (product.sizes && product.sizes.length > 1 && !selectedSize)
    ) {
      toast.error("Selection Required", "Please select all required options");
      return;
    }

    addToCart(
      product,
      1,
      selectedSize,
      selectedColor,
      hasFlashSale ? flashSale.flash_price : null,
    );
    setShowVariantModal(false);
    toast.success(
      "Added to Cart",
      `${product.title} has been added to your cart`,
    );
  };

  const toggleReviewExpanded = (reviewId) => {
    setExpandedReviews((prev) => ({ ...prev, [reviewId]: !prev[reviewId] }));
  };

  // Scroll fullscreen preview to the correct image when opened
  useEffect(() => {
    if (showImagePreview && previewScrollRef.current) {
      const timer = setTimeout(() => {
        previewScrollRef.current?.scrollTo({
          x: previewImageIndex * screenWidth,
          y: 0,
          animated: false,
        });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [showImagePreview]);

  const aiScroll = useAssistantScroll();
  useAssistantActions(!product ? {} : {
    "product.size": aiChoice("Size",selectedSize,setSelectedSize,Array.isArray(product.sizes)?product.sizes:[]),
    "product.color": aiChoice("Colour",selectedColor,setSelectedColor,normalizeColors(product.colors)),
    "product.wishlist": {label:isWishlisted?"Remove from wishlist":"Save to wishlist",confirm:true,disabled:!user||wishlistLoading,
      run:toggleWishlist,check:live=>live&&live.label!==(isWishlisted?"Remove from wishlist":"Save to wishlist"),stop:true},
  });

  if (
    loadingDeepLink ||
    resolvingSkuLink
  ) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <ActivityIndicator size="large" color={themeColors.primary} />
      </View>
    );
  }

  // Deep-linked by SKU but the product doesn't resolve — show an explicit
  // "not found" state instead of silently redirecting home.
  if (!product) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <Ionicons
          name="alert-circle-outline"
          size={48}
          color={themeColors.muted}
        />
        <Text style={{ marginTop: 12, color: themeColors.muted, fontSize: 16 }}>
          Product not found or no longer available
        </Text>
        <Pressable
          onPress={() =>
            navigation.canGoBack()
              ? navigation.goBack()
              : navigation.navigate("Main")
          }
          style={{
            marginTop: 20,
            paddingHorizontal: 24,
            paddingVertical: 10,
            borderRadius: 22,
            backgroundColor: themeColors.primary,
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "600" }}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Web fallback: prompt mobile-web visitors to install the app */}
      <InstallAppBanner />
      <ScrollView {...aiScroll}
        style={styles.scrollView}
        showsVerticalScrollIndicator={false}
        bounces={false}
        contentInsetAdjustmentBehavior="automatic"
        overScrollMode="never"
      >
        {/* Header row — back, title, wishlist (per new design) */}
        <View style={styles.headerRow}>
          <Pressable
            style={styles.headerCircle}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={themeColors.dark} />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Product Details
          </Text>
          <Pressable
            style={styles.headerCircle}
            onPress={toggleWishlist}
            disabled={wishlistLoading}
            accessibilityRole="button"
            accessibilityLabel="Toggle wishlist"
          >
            {wishlistLoading ? (
              <ActivityIndicator size="small" color={themeColors.primary} />
            ) : (
              <Ionicons
                name={isWishlisted ? "heart" : "heart-outline"}
                size={20}
                color={isWishlisted ? themeColors.primary : themeColors.dark}
              />
            )}
          </Pressable>
        </View>

        {/* Hero image card */}
        <View style={styles.heroCard}>
          <ScrollView
            ref={heroScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              const index = Math.round(
                e.nativeEvent.contentOffset.x / (screenWidth - 32),
              );
              setActiveImageIndex(index);
            }}
            scrollEventThrottle={16}
          >
            {mediaItems.map((item, index) =>
              item.type === "video" ? (
                <View
                  key={item.id}
                  style={[styles.productVideoSlide, { width: screenWidth - 32 }]}
                >
                  <FeedVideo
                    source={{ uri: item.uri }}
                    style={styles.productVideoSlide}
                    resizeMode="contain"
                    paused={activeImageIndex !== index}
                    muted={videoMuted}
                    repeat
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={videoMuted ? "Turn sound on" : "Mute video"}
                    onPress={() => setVideoMuted((muted) => !muted)}
                    style={styles.videoSoundButton}
                  >
                    <Ionicons
                      name={videoMuted ? "volume-mute" : "volume-high"}
                      size={18}
                      color="#fff"
                    />
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    setPreviewImageIndex(index);
                    setShowImagePreview(true);
                  }}
                >
                  <ProductDetailImage
                    imageUri={item.uri}
                    style={[styles.heroImage, { width: screenWidth - 32 }]}
                  />
                </Pressable>
              ),
            )}
          </ScrollView>

          {mediaCount > 1 && (
            <View style={styles.pagination}>
              {Array.from({ length: mediaCount }, (_, index) => (
                <View
                  key={index}
                  style={[
                    styles.paginationDot,
                    activeImageIndex === index && styles.paginationDotActive,
                  ]}
                />
              ))}
            </View>
          )}
        </View>

        {/* Thumbnail strip — tap to jump, +N opens the fullscreen preview */}
        {thumbnailItems.length > 1 && (
          <View style={styles.thumbStrip}>
            {thumbnailItems.slice(0, 5).map((item, index) => (
              <Pressable
                key={item.id}
                onPress={() => {
                  heroScrollRef.current?.scrollTo({
                    x: index * (screenWidth - 32),
                    animated: true,
                  });
                  setActiveImageIndex(index);
                }}
                style={[
                  styles.thumb,
                  activeImageIndex === index && styles.thumbActive,
                ]}
              >
                <ProductDetailImage
                  imageUri={item.type === "video" ? item.previewImageUri : item.uri}
                  style={styles.thumbImage}
                />
                {item.type === "video" && (
                  <View style={styles.thumbVideoBadge}>
                    <Ionicons name="videocam" size={12} color="#fff" />
                    <Text style={styles.thumbVideoLabel}>VIDEO</Text>
                  </View>
                )}
              </Pressable>
            ))}
            {thumbnailItems.length > 5 && (
              <Pressable
                style={styles.thumbMore}
                onPress={() => {
                  setPreviewImageIndex(4);
                  setShowImagePreview(true);
                }}
              >
                <ProductDetailImage
                  imageUri={thumbnailItems[4]?.previewImageUri || thumbnailItems[4]?.uri}
                  style={styles.thumbImage}
                />
                <View style={styles.thumbMoreOverlay}>
                  <Text style={styles.thumbMoreText}>
                    +{thumbnailItems.length - 5}
                  </Text>
                </View>
              </Pressable>
            )}
          </View>
        )}

        <View style={styles.content}>
          {/* Category + rating row */}
          <View style={styles.infoTopRow}>
            <Text style={styles.categoryLabel} numberOfLines={1}>
              {product.category || "General"}
            </Text>
            <View style={styles.ratingInline}>
              <Ionicons name="star" size={16} color="#F59E0B" />
              <Text style={styles.ratingInlineText}>
                {reviewCount > 0 ? product.rating?.toFixed(1) || "0.0" : "New"}
              </Text>
              {reviewCount > 0 && (
                <Text style={styles.ratingInlineCount}>({reviewCount})</Text>
              )}
            </View>
          </View>

          <Text style={styles.title} numberOfLines={2}>
            {product.title}
          </Text>

          {hasFlashSale && (
            <View style={styles.flashSaleSection}>
              <FlashSaleCountdown
                endTime={flashSale.end_time}
                startTime={flashSale.start_time}
                withProgressBar
                onExpire={() => {
                  setFlashSale(null);
                  refreshProductData();
                }}
                availableQty={
                  flashSale.max_quantity != null
                    ? Math.max(
                        0,
                        (flashSale.max_quantity || 0) -
                          (flashSale.sold_quantity || 0),
                      )
                    : null
                }
              />
            </View>
          )}

          <View style={styles.priceSection}>
            <View style={styles.priceRow}>
              <View style={styles.priceContainer}>
                <Text style={styles.price}>
                  {formatPrice(product.price, product.discount)}
                </Text>
                {hasFlashSale ? (
                  <>
                    <Text style={styles.originalPrice}>
                      GH₵{originalDisplayPrice.toLocaleString()}
                    </Text>
                    <View style={styles.flashDiscountBadge}>
                      <LinearGradient
                        colors={["#EF4444", "#DC2626"]}
                        style={styles.flashBadgeGradient}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                      >
                        <Ionicons name="flash" size={12} color="#fff" />
                        <Text style={styles.flashDiscountText}>
                          {Math.round(flashSale.discount_percentage)}% OFF
                        </Text>
                      </LinearGradient>
                    </View>
                  </>
                ) : (
                  product.discount > 0 && (
                    <>
                      <Text style={styles.originalPrice}>
                        GH₵{originalDisplayPrice.toLocaleString()}
                      </Text>
                      <View style={styles.discountBadge}>
                        <Text style={styles.discountText}>
                          {product.discount}% OFF
                        </Text>
                      </View>
                    </>
                  )
                )}
              </View>
            </View>
            {/* Savings · shipping · badges — one horizontal meta row */}
            <View style={styles.priceMetaRow}>
              {savingsAmount > 0 && (
                <View style={styles.savingsChip}>
                  <Text style={styles.savingsChipText}>
                    You save GH₵{savingsAmount.toLocaleString()}
                  </Text>
                </View>
              )}

              <View
                style={[
                  styles.metaChip,
                  product.shipping_fee > 0 && styles.metaChipMuted,
                ]}
              >
                <Ionicons
                  name={
                    product.shipping_fee > 0
                      ? "bicycle-outline"
                      : "rocket-outline"
                  }
                  size={13}
                  color={
                    product.shipping_fee > 0 ? themeColors.muted : "#059669"
                  }
                />
                <Text
                  style={[
                    styles.metaChipText,
                    product.shipping_fee > 0 && { color: themeColors.muted },
                  ]}
                >
                  {product.shipping_fee > 0
                    ? `Delivery GH₵${Number(product.shipping_fee).toLocaleString()}`
                    : "Free Delivery"}
                </Text>
              </View>

              {product.allow_pay_on_delivery === true && (
                <View style={styles.metaChip}>
                  <Ionicons name="cash-outline" size={13} color="#059669" />
                  <Text style={styles.metaChipText}>Pay on delivery</Text>
                </View>
              )}

              {/* Badges — shipping/delivery badges are filtered out so they
                  don't duplicate the shipping chip above. */}
              {(() => {
                const productBadges = (product.badges || []).filter(
                  (b) => !/ship|deliver/i.test(String(b)),
                );
                const sellerBadges = (product.seller?.badges || []).filter(
                  (b) => !/ship|deliver/i.test(String(b)),
                );
                const displayBadges =
                  productBadges.length > 0 ? productBadges : sellerBadges;
                if (displayBadges.length === 0) return null;
                return displayBadges.map((label) => {
                  const normalizedLabel = label.toLowerCase();
                  const badgeConfig =
                    PRODUCT_BADGE_CONFIG[normalizedLabel] ||
                    SELLER_BADGE_CONFIG[normalizedLabel];
                  const displayLabel = badgeConfig?.label || label;
                  return (
                    <View
                      key={label}
                      style={[
                        styles.productBadge,
                        {
                          backgroundColor:
                            (badgeConfig?.color || themeColors.primary) + "20",
                        },
                      ]}
                    >
                      {badgeConfig?.icon && (
                        <Ionicons
                          name={badgeConfig.icon}
                          size={12}
                          color={badgeConfig.color || themeColors.primary}
                        />
                      )}
                      <Text
                        style={[
                          styles.productBadgeText,
                          { color: badgeConfig?.color || themeColors.primary },
                        ]}
                      >
                        {displayLabel}
                      </Text>
                    </View>
                  );
                });
              })()}
            </View>
          </View>

          {/* Seller card — avatar, name, chat & share actions */}
          <View style={styles.sellerCard}>
            <View style={styles.sellerLeft}>
              {product.seller?.avatar ? (
                <Image
                  source={{ uri: product.seller.avatar }}
                  style={styles.sellerAvatar}
                />
              ) : (
                <View style={styles.sellerAvatarFallback}>
                  <Text style={styles.sellerAvatarInitial}>
                    {(product.seller?.name || product.vendor || "S")
                      .charAt(0)
                      .toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={styles.sellerMeta}>
                <Text style={styles.sellerName} numberOfLines={1}>
                  {product.seller?.name || product.vendor || "Seller"}
                </Text>
                <Text style={styles.sellerRole}>Seller</Text>
              </View>
            </View>
            <View style={styles.sellerActions}>
              <Pressable
                style={styles.roundAction}
                onPress={hasSellerWhatsApp ? handleSellerWhatsApp : handleChatWithSeller}
                accessibilityRole="button"
                accessibilityLabel={hasSellerWhatsApp ? "Message seller on WhatsApp" : "Chat with seller"}
              >
                {renderMessageIcon(
                  hasSellerWhatsApp ? "logo-whatsapp" : "chatbubble-ellipses",
                  18,
                  sellerMessageColor,
                )}
              </Pressable>
              <Pressable
                style={styles.roundAction}
                onPress={() => handleShareProduct()}
                accessibilityRole="button"
                accessibilityLabel="Share product"
              >
                <Ionicons
                  name="share-outline"
                  size={18}
                  color={themeColors.primary}
                />
              </Pressable>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Specifications</Text>
            <View>
              <View style={styles.specRow}>
                <Text style={styles.specLabel}>Seller</Text>
                <Text style={styles.specValue}>
                  {product.seller?.name || product.vendor}
                </Text>
              </View>
              <View style={styles.specRow}>
                <Text style={styles.specLabel}>Category</Text>
                <Text style={styles.specValue}>{product.category}</Text>
              </View>
              <View style={styles.specRow}>
                <Text style={styles.specLabel}>Rating</Text>
                <Text style={styles.specValue}>
                  {product.rating?.toFixed(1) || "N/A"} / 5.0
                </Text>
              </View>

              {product.weight && (
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>Weight</Text>
                  <Text style={styles.specValue}>
                    {product.weight} {product.weight_unit || "kg"}
                  </Text>
                </View>
              )}

              {product.sku && (
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>SKU</Text>
                  <Text style={styles.specValue}>{product.sku}</Text>
                </View>
              )}

              {product.barcode && (
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>Barcode</Text>
                  <Text style={styles.specValue}>{product.barcode}</Text>
                </View>
              )}

              {product.colors && product.colors.length > 0 && (
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>Available Colors</Text>
                  <View style={styles.colorGrid}>
                    {normalizeColors(product.colors).map((colorName, index) => {
                      const COLOR_MAP = {
                        Black: "#000000",
                        White: "#FFFFFF",
                        Red: "#EF4444",
                        Blue: "#3B82F6",
                        Green: "#10B981",
                        Yellow: "#F59E0B",
                        Purple: "#8B5CF6",
                        Pink: "#EC4899",
                        Orange: "#F97316",
                        Brown: "#92400E",
                        Gray: "#6B7280",
                        Navy: "#1E3A8A",
                      };
                      return (
                        <View key={index} style={styles.colorBadge}>
                          <View
                            style={[
                              styles.colorDot,
                              {
                                backgroundColor: COLOR_MAP[colorName] || "#CCC",
                              },
                            ]}
                          />
                          <Text style={styles.colorName}>{colorName}</Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}

              {product.sizes && product.sizes.length > 0 && (
                <View style={styles.specRow}>
                  <Text style={styles.specLabel}>Available Sizes</Text>
                  <View style={styles.sizeGrid}>
                    {product.sizes.map((size, index) => (
                      <View key={index} style={styles.sizeBadge}>
                        <Text style={styles.sizeName}>{size}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {product.specifications &&
                typeof product.specifications === "object" &&
                Object.keys(product.specifications).length > 0 && (
                  <>
                    <View style={styles.divider} />
                    {Object.entries(product.specifications).map(
                      ([key, value], index) => (
                        <View key={index} style={styles.specRow}>
                          <Text style={styles.specLabel}>{key}</Text>
                          <Text style={styles.specValue}>{value}</Text>
                        </View>
                      ),
                    )}
                  </>
                )}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Product Details</Text>
            <View>
              <Markdown style={markdownStyles} onLinkPress={(url) => {}}>
                {!isDetailsExpanded
                  ? productDetailsText.split("\n").slice(0, 5).join("\n")
                  : productDetailsText}
              </Markdown>
              {canExpandDetails && (
                <Pressable
                  style={styles.expandDetailsButton}
                  onPress={() => setIsDetailsExpanded((prev) => !prev)}
                >
                  <Text style={styles.expandDetailsText}>
                    {isDetailsExpanded ? "Read less" : "Read more"}
                  </Text>
                  <Ionicons
                    name={isDetailsExpanded ? "chevron-up" : "chevron-down"}
                    size={16}
                    color={themeColors.primary}
                  />
                </Pressable>
              )}
            </View>
          </View>

          {productTagList.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Tags</Text>
              <View style={styles.tagsContainer}>
                {productTagList.map((tag, index) => (
                  <Pressable
                    key={`${tag}-${index}`}
                    style={styles.tagChip}
                    onPress={() =>
                      navigation.navigate("SearchResults", { tag, query: "" })
                    }
                  >
                    <Text style={styles.tagText}>{tag}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Similar Products</Text>
            {loadingSimilarProducts ? (
              <View style={styles.similarProductsLoader}>
                <ActivityIndicator size="small" color={themeColors.primary} />
              </View>
            ) : similarFeedItems.length > 0 ? (
              <ScrollView
                horizontal
                style={styles.similarProductsScroll}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.relatedProductsScroller}
              >
                {similarFeedItems.map((item, index) =>
                  item?.__type === "injected_ad" ? (
                    <View
                      key={`similar-ad-${item.id || index}`}
                      style={styles.relatedProductItem}
                    >
                      <InlineAdProductCard ad={item.ad} />
                    </View>
                  ) : (
                    <View key={item.id} style={styles.relatedProductItem}>
                      <ProductCard
                        product={item}
                        compact
                        hideCta
                        onPress={() =>
                          navigation.push("ProductDetail", {
                            product: item,
                          })
                        }
                      />
                    </View>
                  ),
                )}
              </ScrollView>
            ) : (
              <Text style={styles.similarProductsEmpty}>
                No similar products available right now.
              </Text>
            )}
          </View>

          <View style={styles.section}>
            <View style={styles.reviewsHeader}>
              <Text style={styles.sectionTitle}>Reviews ({reviewCount})</Text>
              {user && userHasReviewed ? (
                <Pressable style={styles.editReviewButton} onPress={editReview}>
                  <Ionicons
                    name="create-outline"
                    size={16}
                    color={themeColors.primary}
                  />
                  <Text style={styles.editReviewText}>Edit Review</Text>
                </Pressable>
              ) : user && !userHasReviewed ? (
                <Pressable
                  style={styles.writeReviewButton}
                  onPress={() => setShowReviewModal(true)}
                >
                  <Ionicons
                    name="create-outline"
                    size={16}
                    color={themeColors.primary}
                  />
                  <Text style={styles.writeReviewText}>Write Review</Text>
                </Pressable>
              ) : null}
            </View>
            {reviews.length > 0 ? (
              reviews.map((review) => {
                const commentList = reviewComments[review.id] || [];
                const isExpanded = !!expandedReviews[review.id];
                return (
                  <View key={review.id} style={styles.reviewItem}>
                    {/* Tappable header: stars + date + comment count + chevron */}
                    <Pressable
                      style={styles.reviewHeader}
                      onPress={() => toggleReviewExpanded(review.id)}
                    >
                      <View style={styles.reviewHeaderLeft}>
                        <View style={styles.reviewStars}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Ionicons
                              key={star}
                              name={
                                star <= review.rating ? "star" : "star-outline"
                              }
                              size={14}
                              color={REVIEW_STAR_COLOR}
                            />
                          ))}
                        </View>
                        <Text style={styles.reviewDate}>
                          {new Date(review.created_at).toLocaleDateString()}
                        </Text>
                      </View>
                      <View style={styles.reviewHeaderRight}>
                        {commentList.length > 0 && (
                          <View style={styles.commentCountBadge}>
                            <Ionicons
                              name="chatbubbles"
                              size={11}
                              color={themeColors.primary}
                            />
                            <Text style={styles.commentCountText}>
                              {commentList.length}
                            </Text>
                          </View>
                        )}
                        <Ionicons
                          name={isExpanded ? "chevron-up" : "chevron-down"}
                          size={16}
                          color={themeColors.muted}
                        />
                      </View>
                    </Pressable>

                    {review.comment && (
                      <Text style={styles.reviewText}>{review.comment}</Text>
                    )}

                    {/* Collapsible: comments + reply input */}
                    {isExpanded && (
                      <>
                        {commentList.length > 0 && (
                          <View style={styles.commentsSection}>
                            {commentList.map((comment) => (
                              <View
                                key={comment.id}
                                style={[
                                  styles.commentItem,
                                  comment.seller_id && styles.sellerReplyItem,
                                ]}
                              >
                                <View style={styles.commentHeader}>
                                  <View>
                                    {comment.seller_id ? (
                                      <View style={styles.sellerReplyBadge}>
                                        <Ionicons
                                          name="storefront"
                                          size={12}
                                          color="#fff"
                                        />
                                        <Text style={styles.sellerReplyText}>
                                          Seller Reply
                                        </Text>
                                      </View>
                                    ) : (
                                      <Text style={styles.commentAuthor}>
                                        {comment.user_id === user?.id
                                          ? "You"
                                          : "User"}
                                      </Text>
                                    )}
                                  </View>
                                  <Text style={styles.commentDate}>
                                    {new Date(
                                      comment.created_at,
                                    ).toLocaleDateString()}
                                  </Text>
                                </View>
                                <Text style={styles.commentBody}>
                                  {comment.comment}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}

                        {user && (
                          <View style={styles.addCommentSection}>
                            <TextInput
                              style={styles.commentInput}
                              placeholder="Add a comment..."
                              value={commentInputs[review.id] || ""}
                              onChangeText={(text) =>
                                setCommentInputs((prev) => ({
                                  ...prev,
                                  [review.id]: text,
                                }))
                              }
                              multiline
                              numberOfLines={2}
                            />
                            <Pressable
                              style={[
                                styles.commentButton,
                                submittingComment[review.id] &&
                                  styles.commentButtonDisabled,
                              ]}
                              onPress={() => submitComment(review.id)}
                              disabled={submittingComment[review.id]}
                            >
                              {submittingComment[review.id] ? (
                                <ActivityIndicator size="small" color="#fff" />
                              ) : (
                                <Text style={styles.commentButtonText}>
                                  Comment
                                </Text>
                              )}
                            </Pressable>
                          </View>
                        )}
                      </>
                    )}
                  </View>
                );
              })
            ) : (
              <View style={styles.noReviews}>
                <Ionicons
                  name="chatbubble-outline"
                  size={48}
                  color={themeColors.muted}
                />
                <Text style={styles.noReviewsText}>No reviews yet</Text>
                {user && !userHasReviewed && (
                  <Pressable
                    style={styles.writeFirstReviewButton}
                    onPress={() => setShowReviewModal(true)}
                  >
                    <Text style={styles.writeFirstReviewText}>
                      Be the first to review
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      {(() => {
        const overlayAds = (productAds || []).filter((ad) =>
          ["popup", "fullscreen", "sticky_footer"].includes(
            String(ad?.style || "").toLowerCase(),
          ),
        );
        if (overlayAds.length === 0) return null;
        return <AdRenderer ads={overlayAds} />;
      })()}

      <View style={[styles.footer, { paddingBottom: 24 + insets.bottom }]}>
        <Pressable
          style={styles.chatButton}
          onPress={handleChatWithSeller}
          accessibilityRole="button"
          accessibilityLabel="Chat with seller"
        >
          {renderMessageIcon("chatbubble-ellipses", 24, themeColors.primary)}
        </Pressable>
        <Pressable
          style={[styles.ctaButton, isOutOfStock && styles.ctaDisabled]}
          onPress={handleAddToCart}
          disabled={isOutOfStock}
        >
          <LinearGradient
            colors={
              isOutOfStock
                ? [themeColors.muted, themeColors.muted]
                : [themeColors.primary, themeColors.accent]
            }
            style={styles.ctaGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
          >
            <Ionicons name="cart" size={20} color="#fff" />
            <Text style={styles.ctaText}>
              {isOutOfStock
                ? "Out of Stock"
                : `${isPreorder ? "Preorder" : "Add to Cart"} - ${formatPrice(product.price, product.discount)}`}
            </Text>
          </LinearGradient>
        </Pressable>
      </View>

      {/* Fullscreen Image Preview */}
      <Modal
        visible={showImagePreview}
        transparent={false}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setShowImagePreview(false)}
      >
        <StatusBar
          barStyle="light-content"
        />
        <View style={styles.previewOverlay}>
          {/* Close button — sits above everything */}
          <Pressable
            style={styles.previewClose}
            onPress={() => setShowImagePreview(false)}
          >
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>

          {/* Horizontally paginated image strip, each page is full screen */}
          <ScrollView
            ref={previewScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              const idx = Math.round(
                e.nativeEvent.contentOffset.x / screenWidth,
              );
              setPreviewImageIndex(idx);
            }}
            scrollEventThrottle={16}
            contentContainerStyle={{ alignItems: "center" }}
            style={{ flex: 1 }}
          >
            {previewMediaItems.map((item, index) => (
              <View key={item.id} style={styles.previewPage}>
                {item.type === "video" ? (
                  <View style={styles.previewVideoPage}>
                    <FeedVideo
                      source={{ uri: item.uri }}
                      style={styles.previewImage}
                      resizeMode="contain"
                      paused={previewImageIndex !== index}
                      muted={videoMuted}
                      repeat
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={videoMuted ? "Turn sound on" : "Mute video"}
                      onPress={() => setVideoMuted((muted) => !muted)}
                      style={styles.videoSoundButton}
                    >
                      <Ionicons
                        name={videoMuted ? "volume-mute" : "volume-high"}
                        size={20}
                        color="#fff"
                      />
                    </Pressable>
                  </View>
                ) : (
                  <ProductDetailImage
                    imageUri={item.uri}
                    style={styles.previewImage}
                    resizeMode="contain"
                  />
                )}
              </View>
            ))}
          </ScrollView>

          {/* Bottom: page indicator dots + counter */}
          {previewMediaItems.length > 1 && (
            <View
              style={[styles.previewDotsRow, { bottom: 52 + insets.bottom }]}
            >
              {previewMediaItems.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.previewDot,
                    i === previewImageIndex && styles.previewDotActive,
                  ]}
                />
              ))}
            </View>
          )}
          <Text style={[styles.previewCounter, { bottom: 24 + insets.bottom }]}>
            {previewImageIndex + 1} / {previewMediaItems.length}
          </Text>
        </View>
      </Modal>

      {/* Review Modal */}
      <Modal
        visible={showReviewModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowReviewModal(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {editingReview ? "Edit Your Review" : "Write a Review"}
            </Text>
            <Pressable
              onPress={() => {
                setShowReviewModal(false);
                setEditingReview(false);
                setReviewComment("");
                setReviewRating(5);
              }}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={24} color={themeColors.dark} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.modalContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.productInfo}>
              <Image
                source={{ uri: productImageUrl(product.thumbnail) }}
                style={styles.productImage}
              />
              <View style={styles.productDetails}>
                <Text style={styles.productTitle} numberOfLines={2}>
                  {product.title}
                </Text>
                <Text style={styles.productVendor}>{product.vendor}</Text>
              </View>
            </View>

            <View style={styles.ratingSection}>
              <Text style={styles.sectionLabel}>Rating</Text>
              <View style={styles.starRating}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Pressable key={star} onPress={() => setReviewRating(star)}>
                    <Ionicons
                      name={star <= reviewRating ? "star" : "star-outline"}
                      size={32}
                      color={
                        star <= reviewRating
                          ? REVIEW_STAR_COLOR
                          : themeColors.muted
                      }
                    />
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.commentSection}>
              <Text style={styles.sectionLabel}>Comment</Text>
              <TextInput
                style={styles.commentInput}
                placeholder="Share your experience with this product..."
                value={reviewComment}
                onChangeText={setReviewComment}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
            </View>
          </ScrollView>

          <View
            style={[styles.modalFooter, { paddingBottom: 16 + insets.bottom }]}
          >
            <Pressable
              style={styles.cancelButton}
              onPress={() => {
                setShowReviewModal(false);
                setEditingReview(false);
                setReviewComment("");
                setReviewRating(5);
              }}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[
                styles.submitButton,
                submittingReview && styles.submitDisabled,
              ]}
              onPress={submitReview}
              disabled={submittingReview}
            >
              {submittingReview ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.submitText}>Submit Review</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Variant Selection Modal */}
      <Modal
        visible={showVariantModal}
        animationType="fade"
        transparent
        onRequestClose={() => setShowVariantModal(false)}
      >
        <View style={styles.variantOverlay}>
          <View
            style={[styles.variantModal, { paddingBottom: 20 + insets.bottom }]}
          >
            <View style={styles.variantHeader}>
              <Text style={styles.variantTitle}>Select Options</Text>
              <Pressable onPress={() => setShowVariantModal(false)} hitSlop={8}>
                <Ionicons name="close" size={20} color={themeColors.dark} />
              </Pressable>
            </View>

            {product.colors && product.colors.length > 1 && (
              <View style={styles.variantSection}>
                <Text style={styles.variantLabel}>Color</Text>
                <View style={styles.variantOptionsRow}>
                  {normalizeColors(product.colors).map((colorName, index) => {
                    const COLOR_MAP = {
                      Black: "#000000",
                      White: "#FFFFFF",
                      Red: "#EF4444",
                      Blue: "#3B82F6",
                      Green: "#10B981",
                      Yellow: "#F59E0B",
                      Purple: "#8B5CF6",
                      Pink: "#EC4899",
                      Orange: "#F97316",
                      Brown: "#92400E",
                      Gray: "#6B7280",
                      Navy: "#1E3A8A",
                    };
                    const isSelected = selectedColor === colorName;
                    return (
                      <Pressable
                        key={index}
                        onPress={() => setSelectedColor(colorName)}
                        style={[
                          styles.colorOption,
                          isSelected && styles.colorOptionSelected,
                        ]}
                      >
                        <View
                          style={[
                            styles.smallColorDot,
                            {
                              backgroundColor: COLOR_MAP[colorName] || "#CCC",
                            },
                            isSelected && styles.smallColorDotSelected,
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {product.sizes && product.sizes.length > 1 && (
              <View style={styles.variantSection}>
                <Text style={styles.variantLabel}>Size</Text>
                <View style={styles.variantOptionsRow}>
                  {product.sizes.map((size, index) => {
                    const isSelected = selectedSize === size;
                    return (
                      <Pressable
                        key={index}
                        onPress={() => setSelectedSize(size)}
                        style={[
                          styles.sizeOption,
                          isSelected && styles.sizeOptionSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.sizeOptionText,
                            isSelected && styles.sizeOptionTextSelected,
                          ]}
                        >
                          {size}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            <Pressable
              style={styles.variantAddButton}
              onPress={handleConfirmAddToCart}
            >
              <LinearGradient
                colors={[themeColors.primary, themeColors.accent]}
                style={styles.variantAddGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
              >
                <Text style={styles.variantAddText}>
                  {isPreorder ? "Preorder" : "Add to Cart"}
                </Text>
              </LinearGradient>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const buildProductDetailStyles = (c) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
    },
    loadingContainer: {
      alignItems: "center",
      justifyContent: "center",
    },
    scrollView: {
      flex: 1,
    },
    imageContainer: {
      position: "relative",
      backgroundColor: c.border,
    },
    image: {
      height: 400,
      backgroundColor: c.border,
    },
    imageTopScrim: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      height: 120,
    },
    pagination: {
      position: "absolute",
      bottom: 20,
      left: 0,
      right: 0,
      flexDirection: "row",
      justifyContent: "center",
      gap: 6,
    },
    paginationDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: "rgba(255, 255, 255, 0.5)",
    },
    paginationDotActive: {
      backgroundColor: c.light,
      width: 24,
    },
    backButton: {
      position: "absolute",
      top: 50,
      left: 16,
      width: 42,
      height: 42,
      borderRadius: radius.xl,
      backgroundColor: c.whiteAlpha,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: "#000",
      shadowOpacity: 0.12,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 4,
    },
    topActions: {
      position: "absolute",
      top: 50,
      right: 16,
      flexDirection: "row",
      gap: 10,
    },
    topActionButton: {
      width: 42,
      height: 42,
      borderRadius: radius.xl,
      backgroundColor: c.whiteAlpha,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: "#000",
      shadowOpacity: 0.12,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 4,
    },
    content: {
      padding: 16,
      paddingTop: 18,
      backgroundColor: c.background,
    },
    vendorRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
      marginBottom: 10,
    },
    sellerPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: c.primary + "12",
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: c.primary + "22",
    },
    categoryPill: {
      backgroundColor: c.light,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: c.border,
    },
    categoryPillText: {
      fontSize: 11,
      color: c.muted,
      fontWeight: "700",
      textTransform: "uppercase",
      letterSpacing: 0.5,
    },
    vendor: {
      fontSize: 12,
      color: c.primary,
      fontWeight: "700",
    },
    sellerBadgesRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginBottom: 12,
    },
    sellerBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 12,
    },
    sellerBadgeText: {
      fontSize: 11,
      fontWeight: "600",
    },
    title: {
      fontSize: 22,
      fontWeight: "800",
      color: c.dark,
      lineHeight: 29,
      letterSpacing: -0.3,
      marginTop: 10,
      marginBottom: 4,
    },
    similarProductsScroll: {
      width: "100%",
    },
    relatedProductsScroller: {
      gap: 12,
      paddingVertical: 4,
    },
    relatedProductItem: {
      width: 220,
    },
    badgeRow: {
      marginTop: 12,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    badgeRowContent: {
      flexDirection: "row",
      gap: 6,
      paddingVertical: 2,
    },
    productBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      height: 28,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    productBadgeText: {
      fontSize: 11,
      fontWeight: "600",
    },
    badge: {
      backgroundColor: c.light,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    badgeText: {
      fontSize: 12,
      color: c.primary,
      fontWeight: "600",
    },
    priceSection: {
      marginTop: 12,
      marginBottom: 14,
    },
    priceRow: {
      marginBottom: 0,
    },
    price: {
      fontSize: 28,
      fontWeight: "900",
      color: c.primary,
      letterSpacing: -0.5,
    },
    priceContainer: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      flexWrap: "wrap",
    },
    originalPrice: {
      fontSize: 16,
      color: c.muted,
      textDecorationLine: "line-through",
    },
    discountBadge: {
      backgroundColor: c.accent,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
    },
    discountText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.light,
      textTransform: "uppercase",
    },
    flashSaleSection: {
      marginBottom: 12,
    },
    // Savings · shipping · badges — one horizontal meta row under the price
    priceMetaRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 8,
      marginTop: 12,
    },
    savingsChip: {
      height: 28,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#0596691A",
    },
    savingsChipText: {
      fontSize: 11,
      fontWeight: "700",
      color: "#059669",
    },
    metaChip: {
      height: 28,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    metaChipMuted: {
      backgroundColor: "transparent",
    },
    metaChipText: {
      fontSize: 11,
      fontWeight: "700",
      color: "#059669",
    },
    availableTextDetail: {
      marginTop: 6,
      fontSize: 14,
      fontWeight: "600",
      color: "#DC2626",
    },
    flashDiscountBadge: {
      borderRadius: 6,
      overflow: "hidden",
    },
    flashBadgeGradient: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    flashDiscountText: {
      fontSize: 12,
      fontWeight: "700",
      color: c.light,
      textTransform: "uppercase",
    },
    ratingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginBottom: 12,
    },
    ratingChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: "#FFF7ED",
      borderColor: "#FDBA74",
      borderWidth: 1,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    ratingText: {
      fontSize: 14,
      fontWeight: "700",
      color: c.dark,
    },
    ratingCount: {
      fontSize: 13,
      color: c.muted,
      fontWeight: "500",
    },
    stockRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginBottom: 24,
      paddingBottom: 24,
      borderBottomWidth: 1,
      borderBottomColor: c.light,
    },
    stockText: {
      fontSize: 14,
      fontWeight: "600",
    },
    section: {
      marginBottom: 24,
    },
    sectionPanel: {
      backgroundColor: c.light,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      paddingHorizontal: 14,
      paddingVertical: 4,
    },
    detailsPanel: {
      backgroundColor: c.light,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
    },
    sectionTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: c.dark,
      marginBottom: 12,
    },
    description: {
      fontSize: 15,
      color: c.muted,
      lineHeight: 24,
    },
    expandDetailsButton: {
      marginTop: 10,
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 4,
    },
    expandDetailsText: {
      fontSize: 13,
      fontWeight: "700",
      color: c.primary,
    },
    similarProductsLoader: {
      paddingVertical: 20,
      alignItems: "center",
    },
    similarProductsEmpty: {
      fontSize: 14,
      color: c.muted,
      fontWeight: "500",
    },
    specRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.light,
    },
    specLabel: {
      fontSize: 15,
      color: c.muted,
    },
    specValue: {
      fontSize: 15,
      fontWeight: "600",
      color: c.dark,
    },
    reviewItem: {
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.light,
    },
    reviewHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 8,
    },
    reviewStars: {
      flexDirection: "row",
      gap: 2,
    },
    reviewDate: {
      fontSize: 12,
      color: c.muted,
    },
    reviewText: {
      fontSize: 14,
      color: c.dark,
      lineHeight: 20,
      marginBottom: 8,
    },
    commentsSection: {
      marginTop: 12,
      paddingLeft: 12,
      borderLeftWidth: 2,
      borderLeftColor: c.light,
      gap: 12,
    },
    commentItem: {
      backgroundColor: c.light + "40",
      padding: 10,
      borderRadius: 10,
    },
    sellerReplyItem: {
      backgroundColor: c.primary + "10",
      borderColor: c.primary + "30",
      borderWidth: 1,
    },
    commentHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 4,
    },
    commentAuthor: {
      fontSize: 12,
      fontWeight: "700",
      color: c.dark,
    },
    commentDate: {
      fontSize: 10,
      color: c.muted,
    },
    commentBody: {
      fontSize: 13,
      color: c.dark,
      lineHeight: 18,
    },
    sellerReplyBadge: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: c.primary,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
      gap: 4,
    },
    sellerReplyText: {
      color: c.light,
      fontSize: 10,
      fontWeight: "800",
    },
    footer: {
      padding: 14,
      paddingBottom: 24,
      backgroundColor: c.background,
      borderTopWidth: 1,
      borderTopColor: c.border,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    chatButton: {
      width: 54,
      height: 54,
      borderRadius: radius.full,
      backgroundColor: c.primary + "12",
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1.5,
      borderColor: c.primary + "40",
    },
    messageIcon: {
      position: "relative",
      alignItems: "center",
      justifyContent: "center",
      overflow: "visible",
    },
    messageIconLayer: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    },
    messageGlyph: {
      alignItems: "center",
      justifyContent: "center",
      zIndex: 1,
    },
    chatPulseRing: {
      borderWidth: 1.5,
      zIndex: 2,
    },
    ctaButton: {
      flex: 1,
      borderRadius: radius.xl,
      overflow: "hidden",
      shadowColor: c.primary,
      shadowOpacity: 0.25,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 6,
    },
    ctaDisabled: {
      opacity: 0.6,
    },
    ctaGradient: {
      height: 56,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    ctaText: {
      color: c.light,
      fontSize: 18,
      fontWeight: "700",
    },
    reviewsHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 12,
    },
    writeReviewButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 12,
      paddingVertical: 6,
      backgroundColor: c.light,
      borderRadius: radius.full,
    },
    writeReviewText: {
      fontSize: 14,
      fontWeight: "600",
      color: c.primary,
    },
    noReviews: {
      alignItems: "center",
      paddingVertical: 40,
    },
    noReviewsText: {
      fontSize: 16,
      color: c.muted,
      marginTop: 12,
      marginBottom: 16,
    },
    writeFirstReviewButton: {
      paddingHorizontal: 20,
      paddingVertical: 10,
      backgroundColor: c.primary,
      borderRadius: radius.md,
    },
    writeFirstReviewText: {
      color: c.light,
      fontSize: 14,
      fontWeight: "600",
    },
    modalContainer: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: 24,
    },
    modalHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      padding: 16,
      borderBottomWidth: 1,
      borderBottomColor: c.light,
    },
    modalTitle: {
      fontSize: 20,
      fontWeight: "700",
      color: c.dark,
    },
    closeButton: {
      padding: 4,
    },
    modalContent: {
      flex: 1,
      padding: 16,
    },
    productInfo: {
      flexDirection: "row",
      padding: 16,
      backgroundColor: c.light,
      borderRadius: 12,
      marginBottom: 24,
    },
    productImage: {
      width: 60,
      height: 60,
      borderRadius: 8,
      backgroundColor: "#f0f0f0",
    },
    productDetails: {
      flex: 1,
      marginLeft: 12,
      justifyContent: "center",
    },
    productTitle: {
      fontSize: 16,
      fontWeight: "600",
      color: c.dark,
      marginBottom: 4,
    },
    productVendor: {
      fontSize: 14,
      color: c.muted,
    },
    ratingSection: {
      marginBottom: 24,
    },
    sectionLabel: {
      fontSize: 16,
      fontWeight: "600",
      color: c.dark,
      marginBottom: 12,
    },
    starRating: {
      flexDirection: "row",
      gap: 8,
    },
    commentSection: {
      marginBottom: 24,
    },
    commentInput: {
      borderWidth: 1,
      borderColor: c.light,
      borderRadius: radius.md,
      padding: 12,
      fontSize: 16,
      minHeight: 100,
      textAlignVertical: "top",
      ...(Platform.OS === "web"
        ? { outlineStyle: "none", outlineWidth: 0 }
        : {}),
    },
    modalFooter: {
      flexDirection: "row",
      padding: 16,
      borderTopWidth: 1,
      borderTopColor: c.light,
      gap: 12,
    },
    cancelButton: {
      flex: 1,
      paddingVertical: 14,
      alignItems: "center",
      backgroundColor: c.light,
      borderRadius: radius.md,
    },
    cancelText: {
      fontSize: 16,
      fontWeight: "600",
      color: c.dark,
    },
    submitButton: {
      flex: 2,
      paddingVertical: 14,
      alignItems: "center",
      backgroundColor: c.primary,
      borderRadius: radius.md,
    },
    submitDisabled: {
      opacity: 0.6,
    },
    submitText: {
      fontSize: 16,
      fontWeight: "600",
      color: c.light,
    },
    editReviewButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 12,
      paddingVertical: 6,
      backgroundColor: c.light,
      borderRadius: radius.full,
    },
    editReviewText: {
      fontSize: 14,
      fontWeight: "600",
      color: c.primary,
    },
    commentsSection: {
      marginTop: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: c.light,
    },
    commentItem: {
      marginBottom: 8,
      padding: 8,
      backgroundColor: c.light,
      borderRadius: 8,
    },
    commentText: {
      fontSize: 14,
      color: c.dark,
      lineHeight: 20,
    },
    commentAuthor: {
      fontWeight: "600",
      color: c.primary,
    },
    commentDate: {
      fontSize: 12,
      color: c.muted,
      marginTop: 4,
    },
    addCommentSection: {
      marginTop: 12,
      flexDirection: "row",
      gap: 8,
      alignItems: "flex-end",
    },
    commentInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: c.light,
      borderRadius: radius.md,
      padding: 8,
      fontSize: 14,
      minHeight: 40,
      maxHeight: 80,
      ...(Platform.OS === "web"
        ? { outlineStyle: "none", outlineWidth: 0 }
        : {}),
    },
    commentButton: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      backgroundColor: c.primary,
      borderRadius: radius.md,
      justifyContent: "center",
    },
    commentButtonDisabled: {
      opacity: 0.6,
    },
    commentButtonText: {
      color: c.light,
      fontSize: 14,
      fontWeight: "600",
    },
    colorGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      flex: 1,
    },
    colorBadge: {
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: c.light,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      gap: 6,
    },
    colorDot: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: "rgba(0, 0, 0, 0.1)",
    },
    colorName: {
      fontSize: 13,
      color: c.dark,
      fontWeight: "500",
    },
    sizeGrid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      flex: 1,
    },
    sizeBadge: {
      backgroundColor: c.primary + "15",
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: c.primary + "30",
    },
    sizeName: {
      fontSize: 13,
      color: c.primary,
      fontWeight: "600",
    },
    divider: {
      height: 1,
      backgroundColor: c.light,
      marginVertical: 12,
    },
    tagsContainer: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    tagChip: {
      backgroundColor: c.primary + "15",
      borderRadius: radius.xl,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderWidth: 1,
      borderColor: c.primary + "30",
    },
    tagText: {
      fontSize: 13,
      color: c.primary,
      fontWeight: "500",
    },
    variantOverlay: {
      flex: 1,
      backgroundColor: "rgba(0, 0, 0, 0.5)",
      justifyContent: "flex-end",
    },
    variantModal: {
      backgroundColor: c.background,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 20,
      maxHeight: "50%",
    },
    variantHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 16,
    },
    variantTitle: {
      fontSize: 16,
      fontWeight: "700",
      color: c.dark,
    },
    variantSection: {
      marginBottom: 14,
    },
    variantLabel: {
      fontSize: 13,
      fontWeight: "600",
      color: c.dark,
      marginBottom: 8,
    },
    variantOptionsRow: {
      flexDirection: "row",
      gap: 8,
      flexWrap: "wrap",
    },
    colorOption: {
      padding: 2,
    },
    colorOptionSelected: {
      opacity: 1,
    },
    smallColorDot: {
      width: 40,
      height: 40,
      borderRadius: 20,
      borderWidth: 2,
      borderColor: "#ddd",
    },
    smallColorDotSelected: {
      borderColor: c.primary,
      borderWidth: 3,
    },
    sizeOption: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: c.light,
      backgroundColor: c.light,
      minWidth: 40,
      alignItems: "center",
      justifyContent: "center",
    },
    sizeOptionSelected: {
      borderColor: c.primary,
      backgroundColor: c.primary + "10",
    },
    sizeOptionText: {
      fontSize: 12,
      color: c.dark,
      fontWeight: "500",
    },
    sizeOptionTextSelected: {
      color: c.primary,
      fontWeight: "600",
    },
    variantAddButton: {
      marginTop: 16,
      borderRadius: radius.md,
      overflow: "hidden",
    },
    variantAddGradient: {
      paddingVertical: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    variantAddText: {
      fontSize: 15,
      fontWeight: "600",
      color: c.light,
    },
    productPrice: {
      fontSize: 16,
      fontWeight: "700",
      color: c.primary,
      marginTop: 4,
    },
    // Review dropdown header
    reviewHeaderLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      flex: 1,
    },
    reviewHeaderRight: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    commentCountBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      backgroundColor: c.primary + "15",
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 10,
    },
    commentCountText: {
      fontSize: 11,
      fontWeight: "700",
      color: c.primary,
    },
    // Fullscreen image preview
    previewOverlay: {
      flex: 1,
      backgroundColor: "#000",
    },
    previewClose: {
      position: "absolute",
      top:
        Platform.OS === "android" ? (StatusBar.currentHeight ?? 24) + 12 : 60,
      right: 18,
      zIndex: 20,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: "rgba(255,255,255,0.15)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.25)",
      alignItems: "center",
      justifyContent: "center",
    },
    previewPage: {
      width: Dimensions.get("window").width,
      height: Dimensions.get("window").height,
      alignItems: "center",
      justifyContent: "center",
    },
    previewImage: {
      width: Dimensions.get("window").width,
      height: Dimensions.get("window").height * 0.8,
    },
    previewDotsRow: {
      position: "absolute",
      bottom: 52,
      left: 0,
      right: 0,
      flexDirection: "row",
      justifyContent: "center",
      gap: 6,
    },
    previewDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: "rgba(255,255,255,0.35)",
    },
    previewDotActive: {
      width: 20,
      backgroundColor: c.light,
    },
    previewCounter: {
      position: "absolute",
      bottom: 24,
      left: 0,
      right: 0,
      textAlign: "center",
      color: "rgba(255,255,255,0.55)",
      fontSize: 13,
      fontWeight: "600",
    },
    // ── Redesigned header / hero / seller card ──────────────────────────────
    headerRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      // Android draws the app under the status bar — clear it.
      paddingTop:
        Platform.OS === "android" ? (StatusBar.currentHeight || 0) + 10 : 10,
      paddingBottom: 12,
    },
    headerCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: "700",
      color: c.dark,
      flex: 1,
      textAlign: "center",
      marginHorizontal: 8,
    },
    heroCard: {
      marginHorizontal: 16,
      borderRadius: 20,
      overflow: "hidden",
      backgroundColor: c.border,
    },
    heroImage: {
      height: 360,
      backgroundColor: c.border,
    },
    thumbStrip: {
      flexDirection: "row",
      gap: 10,
      paddingHorizontal: 16,
      marginTop: 14,
    },
    thumb: {
      width: 56,
      height: 56,
      borderRadius: 12,
      overflow: "hidden",
      borderWidth: 2,
      borderColor: "transparent",
    },
    thumbActive: {
      borderColor: c.primary,
    },
    thumbImage: {
      width: "100%",
      height: "100%",
    },
    thumbVideoBadge: {
      position: "absolute",
      right: 4,
      bottom: 4,
      height: 20,
      paddingHorizontal: 5,
      borderRadius: 10,
      backgroundColor: "rgba(15, 23, 42, 0.75)",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.4)",
    },
    thumbVideoLabel: {
      color: "#fff",
      fontSize: 7,
      fontWeight: "800",
      letterSpacing: 0.3,
    },
    thumbMore: {
      width: 56,
      height: 56,
      borderRadius: 12,
      overflow: "hidden",
    },
    thumbMoreOverlay: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: "rgba(15, 23, 42, 0.6)",
      alignItems: "center",
      justifyContent: "center",
    },
    thumbMoreText: {
      color: "#FFFFFF",
      fontSize: 13,
      fontWeight: "800",
    },
    productVideoSlide: {
      height: 360,
      backgroundColor: c.border,
      borderRadius: 20,
      overflow: "hidden",
    },
    videoSoundButton: {
      position: "absolute",
      right: 14,
      bottom: 14,
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(15, 23, 42, 0.72)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.45)",
    },
    previewVideoPage: {
      width: "100%",
      height: "100%",
      alignItems: "center",
      justifyContent: "center",
    },
    infoTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    categoryLabel: {
      fontSize: 13,
      fontWeight: "600",
      color: c.muted,
      flexShrink: 1,
    },
    ratingInline: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    ratingInlineText: {
      fontSize: 14,
      fontWeight: "700",
      color: c.dark,
    },
    ratingInlineCount: {
      fontSize: 12,
      fontWeight: "600",
      color: c.muted,
    },
    sellerCard: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: 14,
      padding: 12,
      borderRadius: 16,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    sellerLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      flex: 1,
      marginRight: 8,
    },
    sellerAvatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: c.border,
    },
    sellerAvatarFallback: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.primary + "22",
    },
    sellerAvatarInitial: {
      color: c.primary,
      fontSize: 16,
      fontWeight: "800",
    },
    sellerMeta: {
      flex: 1,
      gap: 1,
    },
    sellerName: {
      fontSize: 14,
      fontWeight: "700",
      color: c.dark,
    },
    sellerRole: {
      fontSize: 12,
      color: c.muted,
    },
    sellerActions: {
      flexDirection: "row",
      gap: 10,
    },
    roundAction: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
  });

const buildProductDetailMarkdownStyles = (c) =>
  StyleSheet.create({
    body: {
      fontSize: 15,
      color: c.muted,
      lineHeight: 24,
    },
    heading1: {
      fontSize: 20,
      fontWeight: "700",
      color: c.dark,
      marginVertical: 8,
    },
    heading2: {
      fontSize: 18,
      fontWeight: "700",
      color: c.dark,
      marginVertical: 6,
    },
    heading3: {
      fontSize: 16,
      fontWeight: "600",
      color: c.dark,
      marginVertical: 4,
    },
    text: {
      fontSize: 15,
      color: c.muted,
      lineHeight: 24,
    },
    strong: {
      fontWeight: "700",
      color: c.dark,
    },
    em: {
      fontStyle: "italic",
    },
    list_item: {
      marginLeft: 16,
      marginVertical: 4,
    },
    bullet_list: {
      marginVertical: 8,
    },
    code_inline: {
      backgroundColor: c.light,
      color: c.primary,
      paddingHorizontal: 4,
      borderRadius: 4,
      fontFamily: "monospace",
    },
    code_block: {
      backgroundColor: c.light,
      color: c.dark,
      padding: 12,
      borderRadius: 8,
      marginVertical: 8,
      fontFamily: "monospace",
      fontSize: 13,
    },
    link: {
      color: c.primary,
    },
  });
