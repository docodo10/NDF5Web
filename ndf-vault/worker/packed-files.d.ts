// How the page's files reach the Worker: as text, or, for the font, as bytes. Cloudflare's bundler reads them so by their endings.
declare module "*.html" {
  const text: string;
  export default text;
}
declare module "*.txt" {
  const text: string;
  export default text;
}
declare module "*.bin" {
  const bytes: ArrayBuffer;
  export default bytes;
}
