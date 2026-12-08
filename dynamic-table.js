/*!
 * WWX Dynamic Table
 * Framework-agnostic embeddable table block for any CMS or static page.
 * No dependencies. Include dynamic-table.css alongside this file.
 *
 * Usage (auto-init):
 *   <div data-wwx-dynamic-table>
 *     <script type="application/json">{ ... config ... }</script>
 *   </div>
 *
 * Usage (manual):
 *   WWXDynamicTable.render(elementOrSelector, config);
 */
(function (global) {
  "use strict";

  var IDS = 0;
  function nextId(prefix) {
    IDS += 1;
    return prefix + "-" + IDS;
  }

  // ---------------------------------------------------------------------
  // Minimal allowlist HTML sanitizer for CMS-authored rich text fields
  // (headings/subheadings are plain text; richtext cells and the
  // disclaimer field may contain a small set of inline markup).
  // ---------------------------------------------------------------------
  var ALLOWED_TAGS = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, BR: 1, A: 1, SPAN: 1, P: 1, UL: 1, OL: 1, LI: 1 };
  var ALLOWED_ATTRS = { A: ["href", "target", "rel"] };

  function sanitizeHtml(html) {
    if (!html) return "";
    var template = document.createElement("template");
    template.innerHTML = String(html);
    (function clean(node) {
      var children = Array.prototype.slice.call(node.childNodes);
      children.forEach(function (child) {
        if (child.nodeType === 1) {
          var tag = child.tagName;
          if (!ALLOWED_TAGS[tag]) {
            var text = document.createTextNode(child.textContent || "");
            node.replaceChild(text, child);
            return;
          }
          Array.prototype.slice.call(child.attributes).forEach(function (attr) {
            var allowed = ALLOWED_ATTRS[tag] || [];
            if (allowed.indexOf(attr.name) === -1) {
              child.removeAttribute(attr.name);
            }
          });
          if (tag === "A") {
            var href = child.getAttribute("href") || "";
            if (/^\s*javascript:/i.test(href)) {
              child.removeAttribute("href");
            }
            if (child.getAttribute("target") === "_blank") {
              child.setAttribute("rel", "noopener noreferrer");
            }
          }
          clean(child);
        } else if (child.nodeType !== 3) {
          node.removeChild(child);
        }
      });
    })(template.content);
    return template.innerHTML;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function el(tag, attrs, html) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (attrs[key] == null) return;
        node.setAttribute(key, attrs[key]);
      });
    }
    if (html != null) node.innerHTML = html;
    return node;
  }

  // ---------------------------------------------------------------------
  // Cell renderers — one per column type from PRD section 4.
  // Each returns an HTML string to place inside the <td>.
  // ---------------------------------------------------------------------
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
      var text = escapeHtml(cell.prefix || "") + escapeHtml(cell.value) + escapeHtml(cell.suffix || "");
      return '<span class="' + cls + '">' + text + "</span>";
    },
    link: function (cell) {
      if (!cell || !cell.href) return "";
      var target = cell.target === "_blank" ? "_blank" : "_self";
      var rel = target === "_blank" ? ' rel="noopener noreferrer"' : "";
      return (
        '<a class="wwx-dt-link" href="' +
        escapeHtml(cell.href) +
        '" target="' +
        target +
        '"' +
        rel +
        ">" +
        escapeHtml(cell.text || cell.href) +
        "</a>"
      );
    },
    email: function (cell) {
      if (!cell || !cell.address) return "";
      return '<a class="wwx-dt-email" href="mailto:' + escapeHtml(cell.address) + '">' + escapeHtml(cell.text || cell.address) + "</a>";
    },
    phone: function (cell) {
      if (!cell || !cell.number) return "";
      var digits = String(cell.number).replace(/[^\d+]/g, "");
      return '<a class="wwx-dt-phone" href="tel:' + escapeHtml(digits) + '">' + escapeHtml(cell.text || cell.number) + "</a>";
    },
    button: function (cell) {
      if (!cell || !cell.href || !cell.text) return "";
      var style = ["primary", "secondary", "outline"].indexOf(cell.style) !== -1 ? cell.style : "primary";
      var target = cell.target === "_blank" ? "_blank" : "_self";
      var rel = target === "_blank" ? ' rel="noopener noreferrer"' : "";
      return (
        '<a class="wwx-dt-btn wwx-dt-btn--' +
        style +
        '" href="' +
        escapeHtml(cell.href) +
        '" target="' +
        target +
        '"' +
        rel +
        ">" +
        escapeHtml(cell.text) +
        "</a>"
      );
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
    var type = cell.type || column.type;
    var renderer = CELL_RENDERERS[type];
    if (!renderer) return "";
    var html = renderer(cell);
    return html || "";
  }

  // ---------------------------------------------------------------------
  // Column info tooltips — an (i) button next to a column label that
  // explains the column. Shown on hover, on keyboard focus and on tap;
  // dismissable with Escape and hoverable itself (WCAG 1.4.13).
  // ---------------------------------------------------------------------
  var INFO_ICON =
    '<svg class="wwx-dt-tip-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">' +
    '<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/>' +
    '<circle cx="8" cy="4.75" r="1" fill="currentColor"/>' +
    '<path d="M8 7.25v4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    "</svg>";

  var openTip = null;

  // The popover top layer renders above every stacking context and overflow
  // clip on the page. Without it, sticky header cells (each one its own
  // stacking context) paint over a bubble that extends past its own cell.
  var SUPPORTS_POPOVER =
    typeof HTMLElement !== "undefined" && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, "popover");

  function positionTip(tip) {
    var button = tip.button;
    var bubble = tip.bubble;
    var gap = 8;
    var margin = 8;
    var b = button.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    bubble.style.maxWidth = Math.min(280, vw - margin * 2) + "px";
    var w = bubble.offsetWidth;
    var h = bubble.offsetHeight;
    var left = b.left + b.width / 2 - w / 2;
    left = Math.max(margin, Math.min(left, vw - w - margin));
    var top = b.bottom + gap;
    var placement = "below";
    if (top + h > vh - margin && b.top - gap - h >= margin) {
      top = b.top - gap - h;
      placement = "above";
    }
    bubble.style.left = Math.round(left) + "px";
    bubble.style.top = Math.round(top) + "px";
    bubble.setAttribute("data-placement", placement);
    // Arrow follows the button even when the bubble is clamped to the viewport.
    bubble.style.setProperty("--wwx-dt-tip-arrow-x", Math.round(b.left + b.width / 2 - left) + "px");
  }

  function showTip(tip) {
    if (openTip && openTip !== tip) hideTip(openTip);
    clearTimeout(tip.hideTimer);
    if (tip.open) return;
    tip.open = true;
    if (SUPPORTS_POPOVER) {
      tip.bubble.showPopover();
    } else {
      tip.bubble.hidden = false;
    }
    tip.button.classList.add("is-active");
    positionTip(tip);
    openTip = tip;
  }

  function hideTip(tip) {
    clearTimeout(tip.hideTimer);
    if (tip.open) {
      if (SUPPORTS_POPOVER) {
        tip.bubble.hidePopover();
      } else {
        tip.bubble.hidden = true;
      }
    }
    tip.open = false;
    tip.button.classList.remove("is-active");
    tip.pinned = false;
    if (openTip === tip) openTip = null;
  }

  function scheduleHide(tip) {
    if (tip.pinned) return;
    clearTimeout(tip.hideTimer);
    tip.hideTimer = setTimeout(function () {
      hideTip(tip);
    }, 120);
  }

  var tipListenersBound = false;
  function bindGlobalTipListeners() {
    if (tipListenersBound) return;
    tipListenersBound = true;
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && openTip) hideTip(openTip);
    });
    document.addEventListener("click", function (e) {
      if (openTip && !openTip.wrap.contains(e.target)) hideTip(openTip);
    });
    // The bubble is position:fixed (so table overflow can't clip it); keep it
    // attached to its button while the page or the table scrolls.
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

  function buildTip(text, columnLabel, buttonLabel) {
    bindGlobalTipListeners();
    var bubbleId = nextId("wwx-dt-tip");
    var wrap = el("span", { class: "wwx-dt-tip" });
    var button = el(
      "button",
      {
        type: "button",
        class: "wwx-dt-tip-btn",
        "aria-label": columnLabel ? buttonLabel + ": " + columnLabel : buttonLabel,
        // Tooltip pattern (WAI-ARIA APG): the text is the button's
        // description, announced on focus; no aria-expanded, since nothing
        // is disclosed into the reading order.
        "aria-describedby": bubbleId
      },
      INFO_ICON
    );
    var bubble = el(
      "span",
      {
        class: "wwx-dt-tip-bubble",
        role: "tooltip",
        id: bubbleId,
        popover: SUPPORTS_POPOVER ? "manual" : null,
        hidden: SUPPORTS_POPOVER ? null : ""
      },
      escapeHtml(text)
    );
    wrap.appendChild(button);
    wrap.appendChild(bubble);

    var tip = { wrap: wrap, button: button, bubble: bubble, pinned: false, hovered: false, open: false, hideTimer: null };
    wrap.addEventListener("mouseenter", function () {
      tip.hovered = true;
      showTip(tip);
    });
    wrap.addEventListener("mouseleave", function () {
      tip.hovered = false;
      scheduleHide(tip);
    });
    button.addEventListener("focus", function () {
      showTip(tip);
    });
    button.addEventListener("blur", function () {
      if (!tip.hovered) hideTip(tip);
    });
    // Tap/click pins it open (touch screens have no hover); a second click closes it.
    button.addEventListener("click", function (e) {
      e.stopPropagation();
      if (tip.pinned) {
        hideTip(tip);
      } else {
        showTip(tip);
        tip.pinned = true;
      }
    });
    return wrap;
  }

  function tipButtonLabel(config) {
    if (config.tooltipButtonLabel) return String(config.tooltipButtonLabel);
    var lang = (config.lang || document.documentElement.lang || "").toLowerCase();
    return lang.indexOf("he") === 0 || lang.indexOf("iw") === 0 ? "מידע נוסף" : "More info";
  }

  // ---------------------------------------------------------------------
  // Table + panel building
  // ---------------------------------------------------------------------
  function buildTable(config, rows, tabpanelId, tabId, isActive, captionText) {
    var columns = config.columns || [];
    var buttonLabel = tipButtonLabel(config);

    var thead = el("thead");
    var headRow = el("tr");
    columns.forEach(function (col) {
      // hideLabel keeps a column name for screen readers (an empty <th>
      // fails WCAG 1.3.1) while showing nothing, e.g. over a button column.
      var th = el(
        "th",
        { scope: "col", style: col.align ? "text-align:" + col.align : null },
        col.hideLabel
          ? '<span class="wwx-dt-visually-hidden">' + escapeHtml(col.label || "") + "</span>"
          : escapeHtml(col.label || "")
      );
      if (col.tooltip) {
        th.appendChild(buildTip(col.tooltip, col.label, buttonLabel));
      }
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    var tbody = el("tbody");
    rows.forEach(function (row) {
      var tr = el("tr");
      columns.forEach(function (col, colIndex) {
        var cell = row.cells ? row.cells[col.id] : null;
        var content = renderCellContent(col, cell);
        // The first column identifies the row (e.g. a track/plan name), so it
        // doubles as a row header — screen readers then announce it together
        // with the column header for every other cell in that row.
        var isRowHeader = colIndex === 0;
        var attrs = { style: col.align ? "text-align:" + col.align : null };
        if (isRowHeader) attrs.scope = "row";
        var cellEl = el(isRowHeader ? "th" : "td", attrs);
        var cellLabel = el(
          "span",
          { class: col.hideLabel ? "wwx-dt-cell-label wwx-dt-cell-label--hidden" : "wwx-dt-cell-label" },
          escapeHtml(col.label || "")
        );
        // Card mode hides <thead>, so each card's own label carries the tooltip.
        if (col.tooltip) cellLabel.appendChild(buildTip(col.tooltip, col.label, buttonLabel));
        cellEl.appendChild(cellLabel);
        if (content) {
          cellEl.insertAdjacentHTML("beforeend", content);
        }
        tr.appendChild(cellEl);
      });
      tbody.appendChild(tr);
    });

    var table = el("table", { class: "wwx-dt-table" });
    if (captionText) {
      table.appendChild(el("caption", { class: "wwx-dt-visually-hidden" }, escapeHtml(captionText)));
    }
    table.appendChild(thead);
    table.appendChild(tbody);

    var scrollWrap = el("div", { class: "wwx-dt-scroll" });
    scrollWrap.appendChild(table);

    var outerWrap = el("div", { class: "wwx-dt-scroll-outer" });
    outerWrap.appendChild(scrollWrap);

    var panel = el("div", {
      class: "wwx-dt-panel",
      role: tabId ? "tabpanel" : null,
      id: tabpanelId,
      "aria-labelledby": tabId || null,
      // Focusable so keyboard users can move straight into panel content
      // after activating its tab, per the WAI-ARIA Tabs authoring practice —
      // without it, focus would otherwise skip past the panel entirely.
      tabindex: tabId ? "0" : null,
      hidden: isActive ? null : ""
    });
    panel.appendChild(outerWrap);
    return panel;
  }

  function buildTabs(root, categories, panels) {
    var tablist = el("div", { class: "wwx-dt-tabs", role: "tablist" });
    var indicator = el("span", { class: "wwx-dt-tab-indicator", "aria-hidden": "true" });
    var tabs = categories.map(function (cat, index) {
      var tab = el(
        "button",
        {
          type: "button",
          class: "wwx-dt-tab",
          role: "tab",
          id: cat.tabId,
          "aria-selected": index === 0 ? "true" : "false",
          "aria-controls": cat.panelId,
          tabindex: index === 0 ? "0" : "-1"
        },
        escapeHtml(cat.label || "")
      );
      tablist.appendChild(tab);
      return tab;
    });
    tablist.appendChild(indicator);

    function moveIndicator(index) {
      var tab = tabs[index];
      // offsetLeft/offsetWidth are always physical (left-based) px, matching
      // the indicator's own `left`/`width` regardless of RTL vs LTR.
      indicator.style.left = tab.offsetLeft + "px";
      indicator.style.width = tab.offsetWidth + "px";
    }

    var activeIndex = 0;

    function activate(index, focus) {
      tabs.forEach(function (tab, i) {
        var active = i === index;
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
        panels[i].hidden = !active;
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

    root.appendChild(tablist);

    moveIndicator(activeIndex);
    // Tab positions can shift from more than just a window resize — a web
    // font finishing its async load, or surrounding content changing height
    // and toggling a scrollbar, both reflow the tab list without firing a
    // resize event. ResizeObserver catches any of those; the two listeners
    // below are just cheap, harmless backstops where it isn't available.
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(function () {
        moveIndicator(activeIndex);
      }).observe(tablist);
    } else {
      window.addEventListener("resize", function () {
        moveIndicator(activeIndex);
      });
    }
    if (typeof document !== "undefined" && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        moveIndicator(activeIndex);
      });
    }
  }

  // ---------------------------------------------------------------------
  // Full component render
  // ---------------------------------------------------------------------
  function render(target, config) {
    var host = typeof target === "string" ? document.querySelector(target) : target;
    if (!host) throw new Error("WWXDynamicTable: target element not found");
    if (!config || !config.columns || !config.columns.length) {
      throw new Error("WWXDynamicTable: config.columns is required");
    }

    host.innerHTML = "";
    host.classList.add("wwx-dt");
    var mobileMode = config.mobileMode === "cards" ? "cards" : "scroll";
    host.setAttribute("data-mobile-mode", mobileMode);
    if (config.rtl === false) {
      host.setAttribute("dir", "ltr");
    } else if (config.rtl === true) {
      host.setAttribute("dir", "rtl");
    }
    if (config.lang) {
      // Lets a screen reader switch pronunciation rules when this table's
      // content language differs from the host page's declared `lang`.
      host.setAttribute("lang", config.lang);
    }
    var headingText = config.heading && config.heading.text;
    var regionLabel = headingText || config.ariaLabel;
    if (regionLabel) {
      // Only claim the "region" landmark when it can actually be named —
      // an unlabeled region is worse than no landmark at all for screen
      // reader users scanning a page's landmark list.
      host.setAttribute("role", "region");
      host.setAttribute("aria-label", regionLabel);
    }

    if (config.heading && config.heading.text) {
      var level = ["h1", "h2", "h3"].indexOf(config.heading.level) !== -1 ? config.heading.level : "h2";
      host.appendChild(el(level, { class: "wwx-dt-heading" }, escapeHtml(config.heading.text)));
    }
    if (config.subheading) {
      host.appendChild(el("p", { class: "wwx-dt-subheading" }, escapeHtml(config.subheading)));
    }
    if (config.sourceLine) {
      host.appendChild(el("p", { class: "wwx-dt-source" }, escapeHtml(config.sourceLine)));
    }

    var uid = nextId("wwx-dt");
    var categoriesInput = config.categories && config.categories.length ? config.categories : [{ label: null, rows: config.rows || [] }];
    var useTabs = categoriesInput.length > 1;

    var categories = categoriesInput.map(function (cat, index) {
      return {
        label: cat.label,
        rows: cat.rows || [],
        tabId: uid + "-tab-" + index,
        panelId: uid + "-panel-" + index
      };
    });

    var panels = categories.map(function (cat, index) {
      // A visually-hidden <caption> gives each <table> its own accessible
      // name, independent of the "region" landmark above it — needed when
      // there's no heading, and disambiguates each tab's table when there is.
      var captionText = headingText && cat.label ? headingText + " – " + cat.label : headingText || cat.label || null;
      return buildTable(config, cat.rows, cat.panelId, useTabs ? cat.tabId : null, index === 0, captionText);
    });

    if (useTabs) {
      buildTabs(host, categories, panels);
    }
    panels.forEach(function (panel) {
      host.appendChild(panel);
    });

    if (config.disclaimer || config.cta) {
      var footer = el("div", { class: "wwx-dt-footer" });
      if (config.disclaimer) {
        footer.appendChild(el("div", { class: "wwx-dt-disclaimer" }, sanitizeHtml(config.disclaimer)));
      }
      if (config.cta && config.cta.text && config.cta.href) {
        var target = config.cta.target === "_blank" ? "_blank" : "_self";
        var rel = target === "_blank" ? ' rel="noopener noreferrer"' : "";
        footer.appendChild(
          el(
            "p",
            { class: "wwx-dt-cta" },
            '<a class="wwx-dt-btn wwx-dt-btn--primary" href="' +
              escapeHtml(config.cta.href) +
              '" target="' +
              target +
              '"' +
              rel +
              ">" +
              escapeHtml(config.cta.text) +
              "</a>"
          )
        );
      }
      host.appendChild(footer);
    }

    return { destroy: function () { host.innerHTML = ""; } };
  }

  function autoInit(root) {
    var scope = root || document;
    var nodes = scope.querySelectorAll("[data-wwx-dynamic-table]");
    nodes.forEach(function (node) {
      if (node.getAttribute("data-wwx-initialized")) return;
      var config = null;
      var configScript = node.querySelector('script[type="application/json"]');
      if (configScript) {
        try {
          config = JSON.parse(configScript.textContent);
        } catch (e) {
          console.error("WWXDynamicTable: invalid JSON config", e, node);
          return;
        }
      } else if (node.getAttribute("data-config")) {
        try {
          config = JSON.parse(node.getAttribute("data-config"));
        } catch (e) {
          console.error("WWXDynamicTable: invalid data-config JSON", e, node);
          return;
        }
      }
      if (!config) return;
      node.setAttribute("data-wwx-initialized", "true");
      render(node, config);
    });
  }

  var WWXDynamicTable = {
    render: render,
    autoInit: autoInit
  };

  global.WWXDynamicTable = WWXDynamicTable;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        autoInit();
      });
    } else {
      autoInit();
    }
  }
})(typeof window !== "undefined" ? window : this);
