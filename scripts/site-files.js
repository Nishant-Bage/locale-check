// Only the browser entry point and its modules are served or included in dist.
export const siteFiles = new Map([
  ["/index.html", "text/html; charset=utf-8"],
  ["/src/app.js", "text/javascript; charset=utf-8"],
  ["/src/compare.js", "text/javascript; charset=utf-8"],
  ["/src/styles.css", "text/css; charset=utf-8"],
]);

export const projectRoot = new URL("../", import.meta.url);
