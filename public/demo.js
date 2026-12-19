document.querySelector("#recreate").addEventListener("click", () => {
  const el = document.querySelector("#news-sidebar");
  const clone = el.cloneNode(true);
  el.replaceWith(clone);
});
document.querySelector("#duplicate").addEventListener("click", () => {
  const el = document.querySelector("#news-sidebar");
  el.parentElement.append(el.cloneNode(true));
});
document
  .querySelector("#route")
  .addEventListener("click", () => history.pushState({}, "", "/other"));
document
  .querySelector("#restore-route")
  .addEventListener("click", () => history.pushState({}, "", "/news"));
document
  .querySelector("#page-style")
  .addEventListener(
    "click",
    () => (document.querySelector("#news-sidebar").style.flexBasis = "270px"),
  );
document
  .querySelector("#remove-selected")
  .addEventListener("click", () =>
    document.querySelector("#news-sidebar").remove(),
  );
document.querySelector("#test-form").addEventListener("submit", (e) => {
  e.preventDefault();
  document.body.dataset.submitted = "yes";
});
