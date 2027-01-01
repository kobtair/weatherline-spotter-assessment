const linkToken = new URLSearchParams(location.hash.slice(1)).get("review");
if (linkToken) {
  sessionStorage.setItem("weatherline-review", linkToken);
  history.replaceState(null, "", location.pathname + location.search);
}
export const reviewHeaders = () => ({
  "X-Review-Token": sessionStorage.getItem("weatherline-review") || "",
});
