export const previewKey = () => new TextEncoder().encode((process.env.AUTH_SECRET ?? "") + ":preview");
