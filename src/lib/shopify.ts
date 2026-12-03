/* eslint-disable @typescript-eslint/no-explicit-any */
import { getSecrets, type Secrets } from "./secrets";

// Shopify GraphQL Admin API. New stores use a Dev Dashboard app (client id + secret, exchanged for a short-lived token);
// older custom apps have a permanent "shpat_" Admin API token. Both are supported.
const VERSION = () => process.env.SHOPIFY_API_VERSION || "2026-10";
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

export function normalizeShop(input: string) {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (s && !s.includes(".")) s += ".myshopify.com";
  if (!SHOP_RE.test(s)) throw new Error("Store address must be your-store.myshopify.com");
  return s;
}

// SHOPIFY_API_MOCK exists only so the integration can be tested without a real store.
const base = (shop: string) => process.env.SHOPIFY_API_MOCK || `https://${shop}`;
const tokens = new Map<string, { token: string; exp: number }>();

export type ShopifyConfig = NonNullable<Secrets["shopify"]>;

export async function shopifyConfig(projectId: string) {
  const c = (await getSecrets(projectId)).shopify;
  if (!c?.shop || !(c.token || (c.clientId && c.clientSecret))) throw new Error("Shopify is not connected for this project");
  return c;
}

async function accessToken(c: ShopifyConfig) {
  if (c.token) return c.token;
  const key = `${c.shop}:${c.clientId}`;
  const hit = tokens.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const res = await fetch(`${base(c.shop)}/admin/oauth/access_token`, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId!, client_secret: c.clientSecret! }),
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || !j.access_token) throw new Error(`Shopify sign-in failed (${j.error_description ?? j.error ?? res.status}). Check the client id/secret, that the app is installed on this store, and that app and store are in the same organization.`);
  tokens.set(key, { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token as string;
}

export async function gql(c: ShopifyConfig, query: string, variables: Record<string, unknown> = {}) {
  const res = await fetch(`${base(c.shop)}/admin/api/${VERSION()}/graphql.json`, {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: { "content-type": "application/json", "x-shopify-access-token": await accessToken(c) },
    body: JSON.stringify({ query, variables }),
  });
  const j = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`Shopify: HTTP ${res.status} ${typeof j.errors === "string" ? j.errors : ""}`.trim());
  if (j.errors) throw new Error(`Shopify: ${[j.errors].flat().map((e: any) => e.message ?? e).join("; ")}`);
  return j.data;
}

function check(payload: { userErrors?: { field?: string[]; message: string }[] }) {
  if (payload?.userErrors?.length) throw new Error(`Shopify: ${payload.userErrors.map((e) => `${e.field?.join(".") ?? ""} ${e.message}`.trim()).join("; ")}`);
}

const gid = (type: string, id: string) => {
  const n = /(\d+)$/.exec(String(id).trim())?.[1];
  if (!n) throw new Error(`Invalid ${type} id`);
  return `gid://shopify/${type}/${n}`;
};
const num = (id: string) => id.split("/").pop();
const money = (v: unknown) => {
  const n = Number(v);
  if (!(n > 0) || n > 1_000_000) throw new Error("Price must be a positive number");
  return n.toFixed(2);
};

export async function shopInfo(c: ShopifyConfig) {
  const d = await gql(c, `{ shop { name currencyCode primaryDomain { url } } }`);
  return { name: d.shop.name as string, currency: d.shop.currencyCode as string, url: d.shop.primaryDomain?.url as string };
}

export async function listProducts(c: ShopifyConfig, search = "", first = 25) {
  const d = await gql(
    c,
    `query($q: String, $n: Int!) { products(first: $n, query: $q, sortKey: UPDATED_AT, reverse: true) { nodes { id title status handle vendor tags totalInventory seo { title description } variants(first: 5) { nodes { id title price compareAtPrice } } } } }`,
    { q: search || null, n: Math.min(Math.max(first, 1), 50) },
  );
  return (d.products.nodes as any[]).map((p) => ({
    id: num(p.id)!, title: p.title, status: p.status, handle: p.handle, seoTitle: p.seo?.title ?? "", seoDescription: p.seo?.description ?? "",
    variants: p.variants.nodes.map((v: any) => ({ id: num(v.id), title: v.title, price: v.price, compareAtPrice: v.compareAtPrice })),
  }));
}

export async function getProduct(c: ShopifyConfig, id: string) {
  const d = await gql(c, `query($id: ID!) { product(id: $id) { id title status handle descriptionHtml tags seo { title description } variants(first: 20) { nodes { id title price compareAtPrice } } } }`, { id: gid("Product", id) });
  if (!d.product) throw new Error("Product not found");
  return d.product as { id: string; title: string; status: string; handle: string };
}

export type NewProduct = { title: string; descriptionHtml: string; price: number; compareAtPrice?: number; vendor?: string; productType?: string; tags?: string[]; seoTitle?: string; seoDescription?: string; imageUrls?: string[] };

/** Creates a product, ALWAYS as a draft (invisible to shoppers until published). */
export async function createProduct(c: ShopifyConfig, p: NewProduct) {
  const images = (p.imageUrls ?? []).filter((u) => /^https:\/\//i.test(u)).slice(0, 8);
  const input = {
    title: p.title.slice(0, 255),
    descriptionHtml: p.descriptionHtml,
    status: "DRAFT",
    ...(p.vendor ? { vendor: p.vendor } : {}),
    ...(p.productType ? { productType: p.productType } : {}),
    ...(p.tags?.length ? { tags: p.tags.slice(0, 30) } : {}),
    seo: { title: (p.seoTitle || p.title).slice(0, 70), description: (p.seoDescription ?? "").slice(0, 320) },
    productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
    variants: [{ optionValues: [{ optionName: "Title", name: "Default Title" }], price: money(p.price), ...(p.compareAtPrice ? { compareAtPrice: money(p.compareAtPrice) } : {}) }],
    ...(images.length ? { files: images.map((u) => ({ originalSource: u, contentType: "IMAGE", alt: p.title.slice(0, 120) })) } : {}),
  };
  const d = await gql(c, `mutation($input: ProductSetInput!) { productSet(input: $input, synchronous: true) { product { id handle status } userErrors { field message } } }`, { input });
  check(d.productSet);
  return { id: num(d.productSet.product.id)!, handle: d.productSet.product.handle as string };
}

export async function updateProduct(c: ShopifyConfig, id: string, f: { title?: string; descriptionHtml?: string; tags?: string[]; seoTitle?: string; seoDescription?: string }) {
  const product: Record<string, unknown> = { id: gid("Product", id) };
  if (f.title) product.title = f.title.slice(0, 255);
  if (f.descriptionHtml) product.descriptionHtml = f.descriptionHtml;
  if (f.tags) product.tags = f.tags.slice(0, 30);
  if (f.seoTitle || f.seoDescription) product.seo = { ...(f.seoTitle ? { title: f.seoTitle.slice(0, 70) } : {}), ...(f.seoDescription ? { description: f.seoDescription.slice(0, 320) } : {}) };
  const d = await gql(c, `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id } userErrors { field message } } }`, { product });
  check(d.productUpdate);
}

export async function setPrice(c: ShopifyConfig, productId: string, variantId: string, price: number, compareAtPrice?: number) {
  const d = await gql(
    c,
    `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } } }`,
    { productId: gid("Product", productId), variants: [{ id: gid("ProductVariant", variantId), price: money(price), ...(compareAtPrice ? { compareAtPrice: money(compareAtPrice) } : {}) }] },
  );
  check(d.productVariantsBulkUpdate);
}

/** Sets a product ACTIVE or back to DRAFT, and tries to show it on the Online Store sales channel. */
export async function setStatus(c: ShopifyConfig, id: string, status: "ACTIVE" | "DRAFT") {
  const productId = gid("Product", id);
  const d = await gql(c, `mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { userErrors { field message } } }`, { product: { id: productId, status } });
  check(d.productUpdate);
  if (status !== "ACTIVE") return "Product moved back to draft.";
  try {
    const pubs = await gql(c, `{ publications(first: 20) { nodes { id name } } }`);
    const online = (pubs.publications.nodes as any[]).find((p) => /online store/i.test(p.name));
    if (!online) return "Product is active. No Online Store channel was found, check Sales channels in Shopify.";
    const r = await gql(c, `mutation($id: ID!, $input: [PublicationInput!]!) { publishablePublish(id: $id, input: $input) { userErrors { field message } } }`, { id: productId, input: [{ publicationId: online.id }] });
    check(r.publishablePublish);
    return "Product is active and published to the Online Store.";
  } catch (e) {
    return `Product is active, but it could not be added to the Online Store channel automatically (${(e as Error).message.slice(0, 160)}). Tick the channel in Shopify admin.`;
  }
}

export async function createCollection(c: ShopifyConfig, title: string, descriptionHtml: string) {
  const d = await gql(c, `mutation($input: CollectionInput!) { collectionCreate(input: $input) { collection { id handle } userErrors { field message } } }`, { input: { title: title.slice(0, 255), descriptionHtml } });
  check(d.collectionCreate);
  return d.collectionCreate.collection.handle as string;
}

/** Pages (About, Shipping, Returns…) and blog posts are created hidden; publishing is a separate, approved step. */
export async function createPage(c: ShopifyConfig, title: string, body: string) {
  const d = await gql(c, `mutation($page: PageCreateInput!) { pageCreate(page: $page) { page { id handle } userErrors { field message } } }`, { page: { title: title.slice(0, 255), body, isPublished: false } });
  check(d.pageCreate);
  return { id: num(d.pageCreate.page.id)!, handle: d.pageCreate.page.handle as string };
}

export async function createArticle(c: ShopifyConfig, title: string, body: string, summary: string, tags: string[], author: string) {
  const blogs = await gql(c, `{ blogs(first: 1) { nodes { id title } } }`);
  const blog = blogs.blogs.nodes[0];
  if (!blog) throw new Error("The store has no blog yet. Create one in Shopify admin → Content → Blog posts.");
  const d = await gql(c, `mutation($article: ArticleCreateInput!) { articleCreate(article: $article) { article { id handle } userErrors { field message } } }`, {
    article: { blogId: blog.id, title: title.slice(0, 255), body, summary, tags: tags.slice(0, 20), author: { name: author }, isPublished: false },
  });
  check(d.articleCreate);
  return { id: num(d.articleCreate.article.id)!, handle: d.articleCreate.article.handle as string, blog: blog.title as string };
}

export async function publishContent(c: ShopifyConfig, kind: "page" | "article", id: string) {
  const d =
    kind === "page"
      ? (await gql(c, `mutation($id: ID!, $page: PageUpdateInput!) { pageUpdate(id: $id, page: $page) { userErrors { field message } } }`, { id: gid("Page", id), page: { isPublished: true } })).pageUpdate
      : (await gql(c, `mutation($id: ID!, $article: ArticleUpdateInput!) { articleUpdate(id: $id, article: $article) { userErrors { field message } } }`, { id: gid("Article", id), article: { isPublished: true } })).articleUpdate;
  check(d);
}

/** Recent orders, deliberately without customer names, emails or addresses. */
export async function listOrders(c: ShopifyConfig, first = 20) {
  const d = await gql(
    c,
    `query($n: Int!) { orders(first: $n, sortKey: CREATED_AT, reverse: true) { nodes { name createdAt displayFinancialStatus displayFulfillmentStatus totalPriceSet { shopMoney { amount currencyCode } } lineItems(first: 10) { nodes { title quantity } } } } }`,
    { n: Math.min(Math.max(first, 1), 50) },
  );
  return (d.orders.nodes as any[]).map((o) => `${o.name} | ${o.createdAt.slice(0, 10)} | ${o.displayFinancialStatus} / ${o.displayFulfillmentStatus} | ${o.totalPriceSet.shopMoney.amount} ${o.totalPriceSet.shopMoney.currencyCode} | ${o.lineItems.nodes.map((l: any) => `${l.quantity}x ${l.title}`).join(", ")}`);
}
