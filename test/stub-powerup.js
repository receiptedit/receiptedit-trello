/* Stand-in for https://p.trellocdn.com/power-up.min.js in the UI tests. It gives the pages a
   fake `t` with the card, board and storage the test sets in window.__TRELLO__ (see ui.cjs). */
(function () {
  var cfg = window.__TRELLO__ || {};
  var log = (window.__TRELLO_LOG__ = []);
  var store = cfg.store || {};
  var secrets = cfg.secrets || {};
  function pick(obj, fields) {
    if (fields.length === 1 && fields[0] === "all") return obj;
    var out = {};
    fields.forEach(function (f) { out[f] = obj[f]; });
    return out;
  }
  function makeT() {
    return {
      arg: function (name, d) { return (cfg.args || {})[name] !== undefined ? cfg.args[name] : d; },
      card: function () { return Promise.resolve(pick(cfg.card || {}, Array.prototype.slice.call(arguments))); },
      board: function () { return Promise.resolve(pick(cfg.board || {}, Array.prototype.slice.call(arguments))); },
      get: function (scope, vis, key, d) { var v = store[scope + ":" + vis + ":" + key]; return Promise.resolve(v === undefined ? (d === undefined ? null : d) : v); },
      set: function (scope, vis, key, value) { store[scope + ":" + vis + ":" + key] = value; log.push(["set", scope, vis, key, value]); return Promise.resolve(); },
      remove: function () { return Promise.resolve(); },
      loadSecret: function (k) { return Promise.resolve(secrets[k] === undefined ? null : secrets[k]); },
      storeSecret: function (k, v) { secrets[k] = v; log.push(["storeSecret", k]); return Promise.resolve(); },
      clearSecret: function (k) { delete secrets[k]; log.push(["clearSecret", k]); return Promise.resolve(); },
      memberCanWriteToModel: function () { return cfg.canWrite !== false; },
      sizeTo: function () { return Promise.resolve(); },
      attach: function (a) { log.push(["attach", a]); return Promise.resolve(); },
      closeModal: function () { log.push(["closeModal"]); return Promise.resolve(); },
      closePopup: function () { return Promise.resolve(); },
      modal: function (o) { log.push(["modal", o]); return Promise.resolve(); },
      popup: function (o) { log.push(["popup", o]); return Promise.resolve(); },
      authorize: function (url) { log.push(["authorize", url]); return new Promise(function () {}); },
      getRestApi: function () { throw new Error("no app key in tests"); },
    };
  }
  window.TrelloPowerUp = {
    iframe: function (options) { log.push(["iframe", options || null]); return makeT(); },
    initialize: function (handlers, options) { window.__CAPABILITIES__ = handlers; window.__MAKE_T__ = makeT; log.push(["initialize", Object.keys(handlers), options || null]); },
  };
})();
