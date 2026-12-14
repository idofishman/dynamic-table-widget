/*!
 * WWX Dynamic Table
 * Framework-agnostic embeddable table block for any CMS or static page.
 * No dependencies. Include dynamic-table.css alongside this file.
 *
 * Recommended (server-rendered, crawler-visible <table>):
 *   Server:  html = WWXDynamicTable.renderToString(config)   // Node or browser
 *   Page:    output `html` as-is. This script then only adds behavior
 *            (tabs, tooltips) to the existing markup. Nothing is re-rendered.
 *
 * Client-only fallback (crawlers that don't run JS will NOT see the table):
 *   <div data-wwx-dynamic-table>
 *     <script type="application/json">{ ... config ... }</script>
 *   </div>
 *   or WWXDynamicTable.render(elementOrSelector, config);
 */
(function (global) {
  "use strict";

  var HAS_DOM = typeof document !== "undefined";

  var IDS = 0;
  function nextId(prefix) {
    IDS += 1;
    return prefix + "-" + IDS;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function decodeBasicEntities(str) {
    return String(str)
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
  }

  // Blocks javascript:, data:, vbscript: and any other non-web scheme.
  // Relative URLs, #anchors, http(s), mailto and tel pass through.
  function safeUrl(url) {
    var raw = String(url == null ? "" : url);
    var probe = raw.replace(/[\u0000- \u007f-\u009f]/g, "");
    var scheme = /^([a-z][a-z0-9+.\-]*):/i.exec(probe);
    if (scheme && ["http", "https", "mailto", "tel"].indexOf(scheme[1].toLowerCase()) === -1) {
      return "";
    }
    return raw.trim();
  }

  function attrs(map) {
    var out = "";
    Object.keys(map).forEach(function (key) {
      var value = map[key];
      if (value == null || value === false) return;
      out += value === true ? " " + key : " " + key + '="' + escapeHtml(value) + '"';
    });
    return out;
  }

  // ---------------------------------------------------------------------
  // Allowlist HTML sanitizer for CMS-authored rich text (richtext cells,
  // disclaimer). String-based so it runs the same on the server (Node,
  // no DOM) and in the browser: every allowed tag is rebuilt from scratch
  // with only allowed attributes; all other text is escaped.
  // ---------------------------------------------------------------------
  var ALLOWED_TAGS = { b: 1, strong: 1, i: 1, em: 1, u: 1, br: 1, a: 1, span: 1, p: 1, ul: 1, ol: 1, li: 1 };
  var VOID_TAGS = { br: 1 };
  var DROP_WITH_CONTENT = { script: 1, style: 1, template: 1, iframe: 1, object: 1, embed: 1, noscript: 1, textarea: 1, svg: 1, math: 1, title: 1 };
  var TAG_RE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  var ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

  function escapeText(text) {
    // `&` is left alone so authored entities (&nbsp; &amp;) keep working.
    return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function sanitizeHtml(html) {
    if (html == null || html === "") return "";
    var src = String(html);
    var out = "";
    var stack = [];
    var last = 0;
    var match;
    TAG_RE.lastIndex = 0;
    while ((match = TAG_RE.exec(src))) {
      out += escapeText(src.slice(last, match.index));
      last = TAG_RE.lastIndex;
      if (!match[2]) continue; // comment
      var closing = match[1] === "/";
      var tag = match[2].toLowerCase();

      if (!closing && DROP_WITH_CONTENT[tag]) {
        var end = src.toLowerCase().indexOf("</" + tag, last);
        if (end === -1) {
          last = src.length;
          break;
        }
        var gt = src.indexOf(">", end);
        last = TAG_RE.lastIndex = gt === -1 ? src.length : gt + 1;
        continue;
      }
      if (!ALLOWED_TAGS[tag]) continue;

      if (closing) {
        var pos = stack.lastIndexOf(tag);
        if (pos === -1) continue; // stray closer
        while (stack.length > pos) out += "</" + stack.pop() + ">";
        continue;
      }

      var kept = {};
      if (tag === "a") {
        var m;
        ATTR_RE.lastIndex = 0;
        while ((m = ATTR_RE.exec(match[3]))) {
          var name = m[1].toLowerCase();
          var value = decodeBasicEntities(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : "");
          if (name === "href") kept.href = safeUrl(value) || null;
          else if (name === "target") kept.target = value === "_blank" ? "_blank" : null;
        }
        if (kept.target === "_blank") kept.rel = "noopener noreferrer";
      }
      out += "<" + tag + attrs(kept) + ">";
      if (!VOID_TAGS[tag]) stack.push(tag);
    }
    out += escapeText(src.slice(last));
    while (stack.length) out += "</" + stack.pop() + ">";
    return out;
  }

  // ---------------------------------------------------------------------
  // Cell renderers — one per column type. Each returns an HTML string.
  // ---------------------------------------------------------------------
  function anchor(cls, href, target, text) {
    var t = target === "_blank" ? "_blank" : "_self";
    return (
      "<a" +
      attrs({ class: cls, href: href, target: t, rel: t === "_blank" ? "noopener noreferrer" : null }) +
      ">" +
      escapeHtml(text) +
      "</a>"
    );
  }

  var CELL_RENDERERS = {
    richtext: function (cell) {
      if (!cell || (cell.html == null && cell.text == null)) return "";
      var html = cell.html != null ? sanitizeHtml(cell.html) : escapeHtml(cell.text);
      return '<span class="wwx-dt-richtext">' + html + "</span>";
    },
    number: function (cell) {
      if (!cell || cell.value == null || cell.value === "") return "";
      var sentiment = ["positive", "negative", "neutral"].indexOf(cell.sentiment) !== -1 ? cell.sentiment : null;
      var cls = "wwx-dt-number" + (sentiment ? " wwx-dt-number--" + sentiment : "");
      // <bdi> keeps "-1.2%" reading as -1.2% inside RTL text, for people and
      // for parsers that extract the cell text.
      var text = escapeHtml(cell.prefix || "") + escapeHtml(cell.value) + escapeHtml(cell.suffix || "");
      return '<bdi class="' + cls + '">' + text + "</bdi>";
    },
    link: function (cell) {
      var href = cell && safeUrl(cell.href);
      if (!href) return "";
      return anchor("wwx-dt-link", href, cell.target, cell.text || cell.href);
    },
    email: function (cell) {
      if (!cell || !cell.address) return "";
      return '<a class="wwx-dt-email" href="mailto:' + escapeHtml(cell.address) + '">' + escapeHtml(cell.text || cell.address) + "</a>";
    },
    phone: function (cell) {
      if (!cell || !cell.number) return "";
      var digits = String(cell.number).replace(/[^\d+]/g, "");
      return '<a class="wwx-dt-phone" href="tel:' + escapeHtml(digits) + '"><bdi>' + escapeHtml(cell.text || cell.number) + "</bdi></a>";
    },
    button: function (cell) {
      var href = cell && safeUrl(cell.href);
      if (!href || !cell.text) return "";
      var style = ["primary", "secondary", "outline"].indexOf(cell.style) !== -1 ? cell.style : "primary";
      return anchor("wwx-dt-btn wwx-dt-btn--" + style, href, cell.target, cell.text);
    },
    badge: function (cell) {
      if (!cell || !cell.text) return "";
      var tone = ["success", "warning", "danger", "info", "neutral"].indexOf(cell.tone) !== -1 ? cell.tone : "neutral";
      return '<span class="wwx-dt-badge wwx-dt-badge--' + tone + '">' + escapeHtml(cell.text) + "</span>";
    },
    empty: function () {
      return "";
    }
  };

  function renderCellContent(column, cell) {
    if (!cell || cell.type === "empty") return "";
    var renderer = CELL_RENDERERS[cell.type || column.type];
    return renderer ? renderer(cell) || "" : "";
  }

  // ---------------------------------------------------------------------
  // Column info tooltips (markup). The bubble text lives OUTSIDE the
  // <table>, after it, so header cells contain only the column name — a
  // crawler or LLM reading the table gets clean headers, and the
  // explanations are still in the page as plain text.
  // ---------------------------------------------------------------------
  var INFO_ICON =
    '<svg class="wwx-dt-tip-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">' +
    '<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<circle cx="8" cy="4.75" r="1" fill="currentColor"/>' +
    '<path d="M8 7.25v4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    "</svg>";

  function tipButtonLabel(config) {
    if (config.tooltipButtonLabel) return String(config.tooltipButtonLabel);
    var lang = String(config.lang || (config.rtl ? "he" : "") || (HAS_DOM && document.documentElement.lang) || "").toLowerCase();
    return lang.indexOf("he") === 0 || lang.indexOf("iw") === 0 ? "מידע נוסף" : "More info";
  }

  function tipButton(bubbleId, columnLabel, buttonLabel) {
    // Tooltip pattern (WAI-ARIA APG): the text is the button's description,
    // announced on focus. No aria-expanded: nothing is disclosed into the
    // reading order.
    return (
      "<button" +
      attrs({
        type: "button",
        class: "wwx-dt-tip-btn",
        "aria-label": columnLabel ? buttonLabel + ": " + columnLabel : buttonLabel,
        "aria-describedby": bubbleId
      }) +
      ">" +
      INFO_ICON +
      "</button>"
    );
  }

  // ---------------------------------------------------------------------
  // Markup
  // ---------------------------------------------------------------------
  function alignStyle(col) {
    return ["start", "center", "end"].indexOf(col.align) !== -1 ? "text-align:" + col.align : null;
  }

  function tableHtml(config, rows, captionText, tipIds, buttonLabel) {
    var columns = config.columns || [];
    var html = '<table class="wwx-dt-table">';
    if (captionText) html += '<caption class="wwx-dt-visually-hidden">' + escapeHtml(captionText) + "</caption>";

    html += "<thead><tr>";
    columns.forEach(function (col) {
      // hideLabel keeps a column name for screen readers and crawlers (an
      // empty <th> fails WCAG 1.3.1) while showing nothing, e.g. over a
      // button column.
      var label = col.hideLabel
        ? '<span class="wwx-dt-visually-hidden">' + escapeHtml(col.label || "") + "</span>"
        : escapeHtml(col.label || "");
      var tip = tipIds[col.id] ? tipButton(tipIds[col.id], col.label, buttonLabel) : "";
      html += "<th" + attrs({ scope: "col", style: alignStyle(col) }) + ">" + label + tip + "</th>";
    });
    html += "</tr></thead><tbody>";

    rows.forEach(function (row) {
      html += "<tr>";
      columns.forEach(function (col, colIndex) {
        var cell = row.cells ? row.cells[col.id] : null;
        // The first column identifies the row (e.g. a track/plan name), so
        // it doubles as a row header for screen readers and table parsers.
        var tag = colIndex === 0 ? "th" : "td";
        // Card-mode label: drawn by CSS from data-label (::before), so the
        // column name is not repeated inside every cell's text content,
        // which would pollute what crawlers and LLMs extract from the table.
        var labelSlot =
          col.hideLabel || !col.label
            ? ""
            : "<span" +
              attrs({ class: "wwx-dt-cell-label", "data-label": col.label }) +
              ">" +
              (tipIds[col.id] ? tipButton(tipIds[col.id], col.label, buttonLabel) : "") +
              "</span>";
        html +=
          "<" +
          tag +
          attrs({
            scope: colIndex === 0 ? "row" : null,
            style: alignStyle(col)
          }) +
          ">" +
          labelSlot +
          renderCellContent(col, cell) +
          "</" +
          tag +
          ">";
      });
      html += "</tr>";
    });
    html += "</tbody></table>";
    return html;
  }

  function buildParts(config) {
    if (!config || !config.columns || !config.columns.length) {
      throw new Error("WWXDynamicTable: config.columns is required");
    }
    var uid = config.id ? String(config.id).replace(/[^\w-]/g, "") : nextId("wwx-dt");
    var mobileMode = config.mobileMode === "cards" ? "cards" : "scroll";
    var headingText = config.heading && config.heading.text;
    var regionLabel = headingText || config.ariaLabel;
    var hostAttrs = {
      class: "wwx-dt",
      id: config.id ? uid : null,
      "data-wwx-dynamic-table": "",
      "data-wwx-rendered": "",
      "data-mobile-mode": mobileMode,
      dir: config.rtl === true ? "rtl" : config.rtl === false ? "ltr" : null,
      lang: config.lang || null,
      // Only a named region is a useful landmark.
      role: regionLabel ? "region" : null,
      "aria-label": regionLabel || null
    };

    var html = "";
    if (headingText) {
      var level = ["h1", "h2", "h3"].indexOf(config.heading.level) !== -1 ? config.heading.level : "h2";
      html += "<" + level + ' class="wwx-dt-heading">' + escapeHtml(headingText) + "</" + level + ">";
    }
    if (config.subheading) html += '<p class="wwx-dt-subheading">' + escapeHtml(config.subheading) + "</p>";
    if (config.sourceLine) html += '<p class="wwx-dt-source">' + escapeHtml(config.sourceLine) + "</p>";

    var buttonLabel = tipButtonLabel(config);
    var tipIds = {};
    var tipsHtml = "";
    config.columns.forEach(function (col, i) {
      if (!col.tooltip) return;
      var id = uid + "-tip-" + i;
      tipIds[col.id] = id;
      // hidden + popover: stays hidden without JS; enhance() picks the
      // mechanism. Plain text in the page either way.
      tipsHtml +=
        "<span" +
        attrs({ class: "wwx-dt-tip-bubble", role: "tooltip", id: id, popover: "manual", hidden: true }) +
        ">" +
        escapeHtml(col.tooltip) +
        "</span>";
    });

    var cats = config.categories && config.categories.length ? config.categories : [{ label: null, rows: config.rows || [] }];
    var useTabs = cats.length > 1;

    if (useTabs) {
      html += '<div class="wwx-dt-tabs" role="tablist">';
      cats.forEach(function (cat, i) {
        html +=
          "<button" +
          attrs({
            type: "button",
            class: "wwx-dt-tab",
            role: "tab",
            id: uid + "-tab-" + i,
            "aria-selected": i === 0 ? "true" : "false",
            "aria-controls": uid + "-panel-" + i,
            tabindex: i === 0 ? "0" : "-1"
          }) +
          ">" +
          escapeHtml(cat.label || "") +
          "</button>";
      });
      html += '<span class="wwx-dt-tab-indicator" aria-hidden="true"></span></div>';
    }

    cats.forEach(function (cat, i) {
      // Each <table> gets a caption naming it ("heading – category"), so a
      // table read on its own (by a screen reader, a crawler, an LLM) says
      // what it is and which period/category it covers.
      var caption = headingText && cat.label ? headingText + " – " + cat.label : headingText || cat.label || null;
      html +=
        "<div" +
        attrs({
          class: "wwx-dt-panel",
          id: uid + "-panel-" + i,
          role: useTabs ? "tabpanel" : null,
          "aria-labelledby": useTabs ? uid + "-tab-" + i : null,
          tabindex: useTabs ? "0" : null,
          hidden: useTabs && i > 0
        }) +
        '><div class="wwx-dt-scroll-outer"><div class="wwx-dt-scroll">' +
        tableHtml(config, cat.rows || [], caption, tipIds, buttonLabel) +
        "</div></div></div>";
    });

    if (tipsHtml) html += '<div class="wwx-dt-tips">' + tipsHtml + "</div>";

    var cta = config.cta && config.cta.text && safeUrl(config.cta.href) ? config.cta : null;
    if (config.disclaimer || cta) {
      html += '<div class="wwx-dt-footer">';
      if (config.disclaimer) html += '<div class="wwx-dt-disclaimer">' + sanitizeHtml(config.disclaimer) + "</div>";
      if (cta) html += '<p class="wwx-dt-cta">' + anchor("wwx-dt-btn wwx-dt-btn--primary", safeUrl(cta.href), cta.target, cta.text) + "</p>";
      html += "</div>";
    }

    return { attrs: hostAttrs, html: html };
  }

  /** Full widget HTML, wrapper included. Works without a DOM (Node/SSR). */
  function renderToString(config) {
    var parts = buildParts(config);
    return "<div" + attrs(parts.attrs) + ">" + parts.html + "</div>";
  }

  // ---------------------------------------------------------------------
  // Behavior (browser only): attaches to server- or client-rendered markup
  // ---------------------------------------------------------------------
  var SUPPORTS_POPOVER =
    typeof HTMLElement !== "undefined" && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, "popover");

  var tipState = {}; // bubble id -> state (several buttons can share one bubble)
  var openTip = null;

  function positionTip(tip) {
    var bubble = tip.bubble;
    var gap = 8;
    var margin = 8;
    var b = tip.anchor.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    bubble.style.maxWidth = Math.min(280, vw - margin * 2) + "px";
    var w = bubble.offsetWidth;
    var h = bubble.offsetHeight;
    var left = Math.max(margin, Math.min(b.left + b.width / 2 - w / 2, vw - w - margin));
    var top = b.bottom + gap;
    var placement = "below";
    if (top + h > vh - margin && b.top - gap - h >= margin) {
      top = b.top - gap - h;
      placement = "above";
    }
    bubble.style.left = Math.round(left) + "px";
    bubble.style.top = Math.round(top) + "px";
    bubble.setAttribute("data-placement", placement);
    bubble.style.setProperty("--wwx-dt-tip-arrow-x", Math.round(b.left + b.width / 2 - left) + "px");
  }

  function showTip(tip, anchorEl) {
    if (openTip && openTip !== tip) hideTip(openTip);
    clearTimeout(tip.hideTimer);
    if (tip.open && tip.anchor === anchorEl) return;
    if (tip.anchor && tip.anchor !== anchorEl) tip.anchor.classList.remove("is-active");
    tip.anchor = anchorEl;
    if (!tip.open) {
      if (SUPPORTS_POPOVER) tip.bubble.showPopover();
      else tip.bubble.hidden = false;
      tip.open = true;
    }
    anchorEl.classList.add("is-active");
    positionTip(tip);
    openTip = tip;
  }

  function hideTip(tip) {
    clearTimeout(tip.hideTimer);
    if (tip.open) {
      if (SUPPORTS_POPOVER) tip.bubble.hidePopover();
      else tip.bubble.hidden = true;
    }
    tip.open = false;
    tip.pinned = false;
    if (tip.anchor) tip.anchor.classList.remove("is-active");
    if (openTip === tip) openTip = null;
  }

  function scheduleHide(tip) {
    if (tip.pinned) return;
    clearTimeout(tip.hideTimer);
    tip.hideTimer = setTimeout(function () {
      if (!tip.hovered) hideTip(tip);
    }, 120);
  }

  var globalTipListeners = false;
  function bindGlobalTipListeners() {
    if (globalTipListeners) return;
    globalTipListeners = true;
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && openTip) hideTip(openTip);
    });
    document.addEventListener("click", function (e) {
      if (!openTip) return;
      if (openTip.anchor.contains(e.target) || openTip.bubble.contains(e.target)) return;
      hideTip(openTip);
    });
    window.addEventListener(
      "scroll",
      function () {
        if (openTip) positionTip(openTip);
      },
      true
    );
    window.addEventListener("resize", function () {
      if (openTip) positionTip(openTip);
    });
  }

  function getTip(bubble) {
    var tip = tipState[bubble.id];
    if (tip && tip.bubble === bubble) return tip;
    tip = tipState[bubble.id] = { bubble: bubble, anchor: null, open: false, pinned: false, hovered: false, hideTimer: null };
    if (SUPPORTS_POPOVER) bubble.removeAttribute("hidden"); // the popover UA style hides it while closed
    // The bubble is hoverable: moving the pointer onto it keeps it open (WCAG 1.4.13).
    bubble.addEventListener("mouseenter", function () {
      tip.hovered = true;
      clearTimeout(tip.hideTimer);
    });
    bubble.addEventListener("mouseleave", function () {
      tip.hovered = false;
      scheduleHide(tip);
    });
    return tip;
  }

  function wireTips(host) {
    var buttons = host.querySelectorAll(".wwx-dt-tip-btn");
    if (!buttons.length) return;
    bindGlobalTipListeners();
    Array.prototype.forEach.call(buttons, function (button) {
      var bubble = document.getElementById(button.getAttribute("aria-describedby"));
      if (!bubble) return;
      var tip = getTip(bubble);
      button.addEventListener("mouseenter", function () {
        tip.hovered = true;
        showTip(tip, button);
      });
      button.addEventListener("mouseleave", function () {
        tip.hovered = false;
        scheduleHide(tip);
      });
      button.addEventListener("focus", function () {
        showTip(tip, button);
      });
      button.addEventListener("blur", function () {
        if (!tip.hovered && tip.anchor === button) hideTip(tip);
      });
      // Tap/click pins it open (touch has no hover); a second click closes it.
      button.addEventListener("click", function () {
        if (tip.pinned && tip.anchor === button) {
          hideTip(tip);
        } else {
          showTip(tip, button);
          tip.pinned = true;
        }
      });
    });
  }

  function wireTabs(host) {
    var tablist = host.querySelector(".wwx-dt-tabs");
    if (!tablist) return;
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    var panels = tabs.map(function (tab) {
      return document.getElementById(tab.getAttribute("aria-controls"));
    });
    var indicator = tablist.querySelector(".wwx-dt-tab-indicator");
    var activeIndex = Math.max(
      0,
      tabs.findIndex(function (t) {
        return t.getAttribute("aria-selected") === "true";
      })
    );

    function moveIndicator(index) {
      if (!indicator) return;
      // offsetLeft/offsetWidth are physical px in both RTL and LTR.
      indicator.style.left = tabs[index].offsetLeft + "px";
      indicator.style.width = tabs[index].offsetWidth + "px";
    }

    function activate(index, focus) {
      tabs.forEach(function (tab, i) {
        var active = i === index;
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
        if (panels[i]) panels[i].hidden = !active;
      });
      activeIndex = index;
      moveIndicator(index);
      if (focus) tabs[index].focus();
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        activate(index, false);
      });
      tab.addEventListener("keydown", function (e) {
        var lastIndex = tabs.length - 1;
        var next = null;
        if (e.key === "ArrowRight") next = index === lastIndex ? 0 : index + 1;
        else if (e.key === "ArrowLeft") next = index === 0 ? lastIndex : index - 1;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = lastIndex;
        if (next !== null) {
          e.preventDefault();
          activate(next, true);
        }
      });
    });

    moveIndicator(activeIndex);
    // Font loads and scrollbar changes reflow the tabs without a resize event.
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(function () {
        moveIndicator(activeIndex);
      }).observe(tablist);
    } else {
      window.addEventListener("resize", function () {
        moveIndicator(activeIndex);
      });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        moveIndicator(activeIndex);
      });
    }
  }

  /** Adds tabs + tooltip behavior to already-rendered markup. Idempotent. */
  function enhance(target) {
    var host = typeof target === "string" ? document.querySelector(target) : target;
    if (!host || host.getAttribute("data-wwx-enhanced")) return host;
    host.setAttribute("data-wwx-enhanced", "true");
    wireTabs(host);
    wireTips(host);
    return host;
  }

  /** Client-side render into an element (no SSR). */
  function render(target, config) {
    var host = typeof target === "string" ? document.querySelector(target) : target;
    if (!host) throw new Error("WWXDynamicTable: target element not found");
    var parts = buildParts(config);
    host.removeAttribute("data-wwx-enhanced");
    Object.keys(parts.attrs).forEach(function (key) {
      var value = parts.attrs[key];
      if (key === "class") host.classList.add(value);
      else if (value != null) host.setAttribute(key, value);
    });
    host.innerHTML = parts.html;
    enhance(host);
    return {
      destroy: function () {
        host.innerHTML = "";
      }
    };
  }

  function autoInit(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll("[data-wwx-dynamic-table]");
    Array.prototype.forEach.call(nodes, function (node) {
      // Server-rendered: just attach behavior.
      if (node.hasAttribute("data-wwx-rendered")) {
        enhance(node);
        return;
      }
      if (node.getAttribute("data-wwx-initialized")) return;
      var config = null;
      var configScript = node.querySelector('script[type="application/json"]');
      var source = configScript ? configScript.textContent : node.getAttribute("data-config");
      if (!source) return;
      try {
        config = JSON.parse(source);
      } catch (e) {
        console.error("WWXDynamicTable: invalid JSON config", e, node);
        return;
      }
      node.setAttribute("data-wwx-initialized", "true");
      render(node, config);
    });
  }

  var WWXDynamicTable = {
    renderToString: renderToString,
    render: render,
    enhance: enhance,
    autoInit: autoInit,
    sanitizeHtml: sanitizeHtml
  };

  if (typeof module === "object" && module.exports) {
    module.exports = WWXDynamicTable;
  }
  if (global) global.WWXDynamicTable = WWXDynamicTable;

  if (HAS_DOM) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        autoInit();
      });
    } else {
      autoInit();
    }
  }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
