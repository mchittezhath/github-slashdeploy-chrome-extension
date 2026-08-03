(function () {
  "use strict";

  var BUTTON_ID = "copilot-deploy-trigger-button";
  var TOAST_ID = "copilot-deploy-trigger-toast";
  var lastPathname = window.location.pathname;

  function isPullRequestPage() {
    return /^\/tyro-private\/[^/]+\/pull\/\d+\/?$/.test(window.location.pathname);
  }

  function showToast(message, isError) {
    var toast = document.getElementById(TOAST_ID);
    if (!toast) {
      toast = document.createElement("div");
      toast.id = TOAST_ID;
      toast.className = "copilot-deploy-toast";
      document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.classList.toggle("is-error", Boolean(isError));
    toast.classList.add("is-visible");

    window.clearTimeout(showToast._timer);
    showToast._timer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 2200);
  }

  function setNativeTextareaValue(textarea, value) {
    var descriptor = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(textarea, value);
    } else {
      textarea.value = value;
    }

    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function getCommentForm() {
    var commentBoxes = Array.prototype.slice.call(
      document.querySelectorAll("tab-container.js-previewable-comment-form.write-selected")
    );

    for (var i = commentBoxes.length - 1; i >= 0; i -= 1) {
      var textarea = commentBoxes[i].querySelector(
        "textarea#new_comment_field, textarea.js-comment-field, textarea[name='comment[body]']"
      );
      var commentForm = textarea ? textarea.closest("form") : null;

      if (textarea && commentForm) {
        return { form: commentForm, textarea: textarea };
      }
    }

    var forms = Array.prototype.slice.call(document.querySelectorAll("form"));

    for (var i = forms.length - 1; i >= 0; i -= 1) {
      var form = forms[i];
      var fallbackTextarea = form.querySelector(
        "textarea#new_comment_field, textarea.js-comment-field, textarea[name='comment[body]']"
      );

      if (fallbackTextarea) {
        return { form: form, textarea: fallbackTextarea };
      }
    }

    return null;
  }

  function findCommentButton(form) {
    var primaryCommentButton = form.querySelector("button.btn-primary[type='submit']:not([disabled])");
    if (primaryCommentButton) {
      return primaryCommentButton;
    }

    var buttons = Array.prototype.slice.call(
      form.querySelectorAll("button[type='submit']:not([disabled]), input[type='submit']:not([disabled])")
    );

    for (var i = 0; i < buttons.length; i += 1) {
      var exactButton = buttons[i];
      var exactLabel = (exactButton.textContent || exactButton.value || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase();
      if (exactLabel === "comment") {
        return exactButton;
      }
    }

    for (var i = 0; i < buttons.length; i += 1) {
      var button = buttons[i];
      var label = (button.textContent || button.value || "").trim().toLowerCase();
      if (
        label.indexOf("comment") !== -1 &&
        label.indexOf("close") === -1 &&
        label.indexOf("merge") === -1
      ) {
        return button;
      }
    }

    return buttons.length > 0 ? buttons[0] : null;
  }

  function getDocumentBottom() {
    return Math.max(
      document.documentElement.scrollHeight,
      document.body ? document.body.scrollHeight : 0
    );
  }

  function scrollToBottomThen(callback) {
    var targetTop = Math.max(0, getDocumentBottom() - window.innerHeight);

    if (window.scrollY >= targetTop - 4) {
      callback();
      return;
    }

    var startedAt = Date.now();
    var maxWaitMs = 1600;

    window.scrollTo({ top: targetTop, behavior: "smooth" });

    function waitForScrollEnd() {
      var currentTargetTop = Math.max(0, getDocumentBottom() - window.innerHeight);
      var isAtBottom = window.scrollY >= currentTargetTop - 4;
      var timedOut = Date.now() - startedAt > maxWaitMs;

      if (isAtBottom || timedOut) {
        callback();
        return;
      }

      window.requestAnimationFrame(waitForScrollEnd);
    }

    window.requestAnimationFrame(waitForScrollEnd);
  }

  function postDeployComment() {
    scrollToBottomThen(function () {
      var context = getCommentForm();
      if (!context) {
        showToast("Could not find the PR comment box.", true);
        return;
      }

      setNativeTextareaValue(context.textarea, "/deploy");

      var submit = findCommentButton(context.form);
      if (!submit) {
        showToast("Comment button was not found.", true);
        return;
      }

      submit.click();
      showToast("Posted /deploy.", false);
    });
  }

  function createButton() {
    var button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.className = "copilot-deploy-button";
    button.textContent = "/deploy";
    button.title = "Post /deploy comment";
    button.addEventListener("click", postDeployComment);
    return button;
  }

  function mountButton() {
    var existing = document.getElementById(BUTTON_ID);
    if (existing) {
      existing.style.display = isPullRequestPage() ? "block" : "none";
      return;
    }

    var button = createButton();
    button.style.display = isPullRequestPage() ? "block" : "none";
    document.body.appendChild(button);
  }

  function onRouteChange() {
    mountButton();
  }

  function installNavigationListeners() {
    var originalPushState = history.pushState;
    var originalReplaceState = history.replaceState;

    function handleIfPathChanged() {
      if (window.location.pathname !== lastPathname) {
        lastPathname = window.location.pathname;
        onRouteChange();
      }
    }

    history.pushState = function () {
      var result = originalPushState.apply(this, arguments);
      handleIfPathChanged();
      return result;
    };

    history.replaceState = function () {
      var result = originalReplaceState.apply(this, arguments);
      handleIfPathChanged();
      return result;
    };

    window.addEventListener("popstate", handleIfPathChanged);
    window.addEventListener("hashchange", handleIfPathChanged);

    var observer = new MutationObserver(handleIfPathChanged);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  mountButton();
  installNavigationListeners();
  window.addEventListener("turbo:load", onRouteChange);
})();