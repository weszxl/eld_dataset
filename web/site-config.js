window.SITE_FEATURES = Object.freeze({
  showModelsPage: false,
});

document.querySelectorAll('[data-feature="models"]').forEach((link) => {
  const hidden = !window.SITE_FEATURES.showModelsPage;
  link.hidden = hidden;
  if (hidden) link.style.setProperty("display", "none", "important");
  else link.style.removeProperty("display");
});
