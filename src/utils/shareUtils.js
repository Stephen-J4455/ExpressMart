// Share and Deeplinking Utilities for tagit
import { Platform, Share, Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useToast } from '../context/ToastContext';

/**
 * Generate deeplink URLs for various app content
 */
export const generateDeepLink = (type, id, params = {}) => {
  const baseUrl = 'expressmart://';
  
  switch (type) {
    case 'service':
      return `${baseUrl}services/${encodeURIComponent(id)}`;
    case 'product':
      return `${baseUrl}product/${id}`;
    case 'store':
      return `${baseUrl}store/${id}`;
    case 'category':
      return `${baseUrl}category/${id}`;
    case 'order':
      return `${baseUrl}orders/${id}`;
    case 'chat':
      return `${baseUrl}chat/${id}`;
    case 'status':
      return `${baseUrl}status/${id}`;
    case 'home':
      return `${baseUrl}home`;
    case 'search':
      const query = params.query ? `?query=${encodeURIComponent(params.query)}` : '';
      return `${baseUrl}search${query}`;
    default:
      return baseUrl;
  }
};

/**
 * Generate web URLs for sharing (fallback for non-app users)
 */
export const generateWebUrl = (type, id, params = {}) => {
  const baseUrl = 'https://tagitshop.online';
  
  switch (type) {
    case 'service':
      return `${baseUrl}/services/${encodeURIComponent(id)}`;
    case 'product':
      return `${baseUrl}/product/${id}`;
    case 'store':
      return `${baseUrl}/store/${id}`;
    case 'category':
      return `${baseUrl}/category/${id}`;
    case 'home':
      return baseUrl;
    default:
      return baseUrl;
  }
};

/**
 * Share content with native share sheet
 */
export const shareContent = async (title, message, url = null) => {
  try {
    const content = {
      title,
      message: url ? `${message}\n\n${url}` : message,
    };
    
    if (Platform.OS === 'web') {
      // Web sharing API
      if (navigator.share) {
        await navigator.share({
          title,
          text: message,
          url: url || window.location.href,
        });
      } else {
        // Fallback: copy to clipboard
        await Clipboard.setStringAsync(url ? `${message}\n${url}` : message);
        return { success: true, method: 'clipboard' };
      }
    } else {
      // Native share sheet
      const result = await Share.share(content);
      
      if (result.action === Share.sharedAction) {
        return { success: true, method: 'share' };
      }
    }
    
    return { success: true, method: 'share' };
  } catch (error) {
    if (error.name === 'AbortError') return { success: false, cancelled: true };
    console.error('Error sharing content:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Share a product with deeplink
 */
export const shareProduct = async (productId, productTitle, productImage = null) => {
  const webUrl = generateWebUrl('product', productId);
  
  const message = `Check out "${productTitle}" on tagit!`;
  
  // Share the universal web link so recipients without the app still land on
  // the product page, while app users are deep-linked via universal links.
  return shareContent('Share Product', message, webUrl);
};

export const shareService = (id, title) =>
  shareContent('Share Service', `Check out "${title}" on tagit!`, generateWebUrl('service', id));

/**
 * Share a reel (Feed video) — shares the underlying product deeplink so the
 * recipient lands on the product detail page. A reel is just a product
 * showcase, so the share target is the product, not the video.
 */
export const shareReel = async (reel) => {
  const productId = reel?.product_id || reel?.id;
  const title = reel?.title || 'this product';
  if (!productId) {
    return { success: false, error: 'Missing product' };
  }
  const message = `Check out "${title}" on tagit!`;
  return shareContent('Share Product', message, generateWebUrl('product', productId));
};

/**
 * Share a store/seller with deeplink
 */
export const shareStore = async (sellerId, storeName, storeImage = null) => {
  const webUrl = generateWebUrl('store', sellerId);
  
  const message = `Check out "${storeName}" on tagit!`;
  
  return shareContent('Share Store', message, webUrl);
};

/**
 * Share content to a specific social platform.
 * platform: 'instagram' | 'facebook' | 'twitter' | 'whatsapp' | 'messenger'
 */
export const shareToPlatform = async (platform, title, message, url = null) => {
  const content = {
    title,
    message: url ? `${message}\n\n${url}` : message,
  };

  try {
    if (Platform.OS === 'web') {
      // On web, open the platform's share URL in a new tab/window.
      const shareUrl = buildPlatformShareUrl(platform, message, url);
      if (shareUrl) {
        window.open(shareUrl, '_blank');
        return { success: true, method: 'web', platform };
      }
      // Fallback: copy to clipboard.
      await Clipboard.setStringAsync(url ? `${message}\n${url}` : message);
      return { success: true, method: 'clipboard', platform };
    }

    // Native: use the platform-specific URL scheme when available, otherwise
    // fall back to the generic share sheet.
    const schemeUrl = buildPlatformShareUrl(platform, message, url);
    if (schemeUrl) {
      const canOpen = await Linking.canOpenURL(schemeUrl);
      if (canOpen) {
        await Linking.openURL(schemeUrl);
        return { success: true, method: 'native', platform };
      }
    }

    // Fallback to generic share sheet.
    const result = await Share.share(content);
    if (result.action === Share.sharedAction) {
      return { success: true, method: 'share_sheet', platform };
    }
    return { success: true, method: 'share_sheet', platform };
  } catch (error) {
    console.error(`Error sharing to ${platform}:`, error);
    return { success: false, error: error.message, platform };
  }
};

/**
 * Build a platform-specific share URL.
 */
const buildPlatformShareUrl = (platform, message, url = null) => {
  const encodedMessage = encodeURIComponent(message);
  const encodedUrl = url ? encodeURIComponent(url) : '';

  switch (platform) {
    case 'whatsapp':
      return `whatsapp://send?text=${encodedMessage}${encodedUrl ? `%20${encodedUrl}` : ''}`;
    case 'instagram':
      // Instagram doesn't support deep-link prefill for posts; open the app.
      return 'instagram://';
    case 'facebook':
      return `fb://share?link=${encodedUrl}&text=${encodedMessage}`;
    case 'twitter':
      return `twitter://post?message=${encodedMessage}${encodedUrl ? `%20${encodedUrl}` : ''}`;
    case 'messenger':
      return `fb-messenger://share?link=${encodedUrl}&text=${encodedMessage}`;
    default:
      return null;
  }
};

/**
 * Share a product to a specific platform.
 */
export const shareProductToPlatform = async (platform, productId, productTitle, productImage = null) => {
  const webUrl = generateWebUrl('product', productId);
  const message = `Check out "${productTitle}" on tagit!`;
  return shareToPlatform(platform, 'Share Product', message, webUrl);
};

/**
 * Share a store to a specific platform.
 */
export const shareStoreToPlatform = async (platform, sellerId, storeName, storeImage = null) => {
  const webUrl = generateWebUrl('store', sellerId);
  const message = `Check out "${storeName}" on tagit!`;
  return shareToPlatform(platform, 'Share Store', message, webUrl);
};

/**
 * Hook for using share utilities with toast notifications
 */
export const useShare = () => {
  const toast = useToast();
  
  const shareWithToast = async (type, id, params = {}, title = 'Share') => {
    try {
      const result = await shareContent(
        title,
        `Check this out on tagit!`,
        generateWebUrl(type, id, params)
      );
      
      if (result.success) {
        toast.success('Shared successfully!');
      } else {
        toast.error('Failed to share');
      }
      
      return result;
    } catch (error) {
      toast.error('Failed to share');
      return { success: false, error: error.message };
    }
  };

  const copyLinkWithToast = async (type, id, params = {}) => {
    try {
      const result = await copyDeepLink(type, id, params);
      
      if (result.success) {
        toast.success('Link copied to clipboard!');
      } else {
        toast.error('Failed to copy link');
      }
      
      return result;
    } catch (error) {
      toast.error('Failed to share');
      return { success: false, error: error.message };
    }
  };

  const shareToPlatformWithToast = async (platform, type, id, params = {}) => {
    const webUrl = generateWebUrl(type, id, params);
    const title = type === 'store' ? 'Check out this store!' : 'Check out this product!';
    try {
      const result = await shareToPlatform(platform, title, `Check this out on tagit!`, webUrl);
      if (result.success) {
        toast.success(`Shared to ${platform.charAt(0).toUpperCase() + platform.slice(1)}`);
      } else {
        toast.error(`Failed to share to ${platform}`);
      }
      return result;
    } catch (error) {
      toast.error(`Failed to share to ${platform}`);
      return { success: false, error: error.message };
    }
  };
  
  return {
    generateDeepLink,
    generateWebUrl,
    shareContent,
    shareProduct,
    shareService,
    shareStore,
    shareSearch,
    copyDeepLink,
    openDeepLink,
    shareToPlatform,
    shareProductToPlatform,
    shareStoreToPlatform,
    shareWithToast,
    copyLinkWithToast,
    shareToPlatformWithToast,
  };
};

/**
 * Share a search query
 */
export const shareSearch = async (query) => {
  const deeplink = generateDeepLink('search', null, { query });
  
  const message = `Search for "${query}" on tagit!`;
  
  return shareContent('Share Search', message, deeplink);
};

/**
 * Copy deeplink to clipboard
 */
export const copyDeepLink = async (type, id, params = {}) => {
  try {
    const deeplink = generateDeepLink(type, id, params);
    await Clipboard.setStringAsync(deeplink);
    return { success: true, deeplink };
  } catch (error) {
    console.error('Error copying deeplink:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Open deeplink in app or fallback to web
 */
export const openDeepLink = async (type, id, params = {}) => {
  try {
    const deeplink = generateDeepLink(type, id, params);
    const webUrl = generateWebUrl(type, id, params);
    
    // Try to open in app first
    const canOpen = await Linking.canOpenURL(deeplink);
    
    if (canOpen) {
      await Linking.openURL(deeplink);
      return { success: true, openedIn: 'app' };
    } else {
      // Fallback to web
      await Linking.openURL(webUrl);
      return { success: true, openedIn: 'web' };
    }
  } catch (error) {
    console.error('Error opening deeplink:', error);
    return { success: false, error: error.message };
  }
};

export default {
  generateDeepLink,
  generateWebUrl,
  shareContent,
  shareProduct,
  shareService,
  shareStore,
  shareSearch,
  copyDeepLink,
  openDeepLink,
  shareToPlatform,
  shareProductToPlatform,
  shareStoreToPlatform,
  useShare,
};