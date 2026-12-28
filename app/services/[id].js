import { useLocalSearchParams } from "expo-router";
import OriginalHomePage from "../../src/web/OriginalHomePage";
import { createPageMetadata, getPublicService, publicImageUrl } from "../../src/web/seoData";

export async function generateMetadata(_request, params) {
  const id = String(params.id || "");
  const service = await getPublicService(id);
  return createPageMetadata({
    title: service ? service.title + " | Tagit" : "Service | Tagit",
    description: service?.description || "Discover services on Tagit.",
    path: "/services/" + encodeURIComponent(id),
    image: publicImageUrl(service?.media?.[0]),
    indexable: Boolean(service),
  });
}

export default function SharedServicePage() {
  const { id } = useLocalSearchParams();
  return <OriginalHomePage key={id} serviceId={id} />;
}
