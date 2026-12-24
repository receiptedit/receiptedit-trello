// Return page for Trello's own authorization (only used when the Power-Up has a Trello API key).
// Same hand-off as the Trello client library: postMessage to the Power-Up, then localStorage.
(function () {
  var match = window.location.hash.match(/token=([^&]*)?/);
  if (!match) return;
  var token = match[1] || "";
  history.replaceState(null, "", window.location.pathname);
  try { localStorage.setItem("trello_token", token); } catch (e) { /* storage blocked */ }
  try { if (window.opener) window.opener.postMessage(token, window.location.origin); } catch (e) { /* no opener */ }
  setTimeout(function () { window.close(); }, 500);
})();
