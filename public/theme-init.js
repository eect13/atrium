(function () {
  try {
    var raw = localStorage.getItem("atrium.v1");
    var theme = "dark";
    if (raw) {
      var parsed = JSON.parse(raw);
      var t = parsed && parsed.state && parsed.state.theme;
      if (t === "light" || t === "dark") theme = t;
    }
    var r = document.documentElement;
    r.classList.toggle("light", theme === "light");
    r.style.colorScheme = theme;
  } catch {
    /* ignore storage restrictions */
  }
})();
