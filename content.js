(function () {
  "use strict";

  var BUTTON_ID = "copilot-deploy-trigger-button";
  var TOAST_ID = "copilot-deploy-trigger-toast";
  var DEPLOY_COMMAND = "/deploy";

  // The new comment box only enables its Comment button after React re-renders with the text.
  var SUBMIT_READY_TIMEOUT_MS = 3000;
  var POLL_INTERVAL_MS = 50;
  // Ignore further clicks briefly after posting so a double-click can't post /deploy twice.
  var POST_COOLDOWN_MS = 2000;

  // New (React) pull request page. Prefer these hooks to the generated CSS-module class names
  // (e.g. "prc-Textarea-TextArea-snlco"), which change whenever GitHub ships a new build.
  var REACT_COMMENT_FORM_SELECTOR = "form[aria-label='Add comment form']";
  var REACT_SUBMIT_BUTTON_SELECTOR = "button[data-telemetry-action='pull_requests.comments.submit']";

  // Classic pull request page.
  var CLASSIC_COMMENT_BOX_SELECTOR = "tab-container.js-previewable-comment-form.write-selected";
  var CLASSIC_TEXTAREA_SELECTOR =
    "textarea#new_comment_field, textarea.js-comment-field, textarea[name='comment[body]']";

  var lastPathname = window.location.pathname;
  var isPosting = false;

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

  function getReactCommentForm() {
    var form = document.querySelector(REACT_COMMENT_FORM_SELECTOR);
    if (!form) {
      var submitButton = document.querySelector(REACT_SUBMIT_BUTTON_SELECTOR);
      form = submitButton ? submitButton.closest("form") : null;
    }

    var textarea = form ? form.querySelector("textarea") : null;
    return textarea ? { form: form, textarea: textarea } : null;
  }

  function getClassicCommentForm() {
    var commentBoxes = Array.prototype.slice.call(
      document.querySelectorAll(CLASSIC_COMMENT_BOX_SELECTOR)
    );

    for (var i = commentBoxes.length - 1; i >= 0; i -= 1) {
      var textarea = commentBoxes[i].querySelector(CLASSIC_TEXTAREA_SELECTOR);
      var commentForm = textarea ? textarea.closest("form") : null;

      if (textarea && commentForm) {
        return { form: commentForm, textarea: textarea };
      }
    }

    var forms = Array.prototype.slice.call(document.querySelectorAll("form"));

    for (var i = forms.length - 1; i >= 0; i -= 1) {
      var form = forms[i];
      var fallbackTextarea = form.querySelector(CLASSIC_TEXTAREA_SELECTOR);

      if (fallbackTextarea) {
        return { form: form, textarea: fallbackTextarea };
      }
    }

    return null;
  }

  function getCommentForm() {
    return getReactCommentForm() || getClassicCommentForm();
  }

  function getButtonLabel(button) {
    return (button.textContent || button.value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  // In the new UI, Comment is a React-handled type="button" rather than a submit button, and it
  // stays in the DOM (aria-disabled) while the box is empty, so it is returned even when disabled.
  function findReactCommentButton(form) {
    var telemetryButton = form.querySelector(REACT_SUBMIT_BUTTON_SELECTOR);
    if (telemetryButton) {
      return telemetryButton;
    }

    var buttons = form.querySelectorAll("button[type='button']");
    for (var i = 0; i < buttons.length; i += 1) {
      if (getButtonLabel(buttons[i]) === "comment") {
        return buttons[i];
      }
    }

    return null;
  }

  function findClassicCommentButton(form) {
    var primaryCommentButton = form.querySelector("button.btn-primary[type='submit']:not([disabled])");
    if (primaryCommentButton) {
      return primaryCommentButton;
    }

    var buttons = Array.prototype.slice.call(
      form.querySelectorAll("button[type='submit']:not([disabled]), input[type='submit']:not([disabled])")
    );

    for (var i = 0; i < buttons.length; i += 1) {
      var exactButton = buttons[i];
      if (getButtonLabel(exactButton) === "comment") {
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

  function findCommentButton(form) {
    return findReactCommentButton(form) || findClassicCommentButton(form);
  }

  function isButtonReady(button) {
    return (
      !button.disabled &&
      button.getAttribute("aria-disabled") !== "true" &&
      button.getAttribute("data-inactive") !== "true" &&
      button.getAttribute("data-loading") !== "true"
    );
  }

  // Polls check() until it returns a value or timeoutMs passes, then calls done(value or null).
  // The first check runs on a later task so any re-render GitHub defers for the new text has
  // landed; clicking earlier can submit whatever the comment box held before.
  function waitFor(check, timeoutMs, done) {
    var deadline = Date.now() + timeoutMs;

    function poll() {
      var result = check();
      if (result || Date.now() >= deadline) {
        done(result || null);
        return;
      }

      window.setTimeout(poll, POLL_INTERVAL_MS);
    }

    window.setTimeout(poll, POLL_INTERVAL_MS);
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

  function setPosting(value) {
    isPosting = value;

    var button = document.getElementById(BUTTON_ID);
    if (button) {
      button.disabled = value;
    }
  }

  function fillAndSubmit(context) {
    // The new UI puts the comment box above the comments (newest first), not at the page bottom.
    context.form.scrollIntoView({ behavior: "smooth", block: "center" });
    setNativeTextareaValue(context.textarea, DEPLOY_COMMAND);

    waitFor(
      function () {
        var button = findCommentButton(context.form);
        var isReady =
          button && isButtonReady(button) && context.textarea.value === DEPLOY_COMMAND;
        return isReady ? button : null;
      },
      SUBMIT_READY_TIMEOUT_MS,
      function (submit) {
        if (!submit) {
          setPosting(false);
          showToast(
            findCommentButton(context.form)
              ? "GitHub did not enable the Comment button."
              : "Comment button was not found.",
            true
          );
          return;
        }

        submit.click();
        showToast("Posted /deploy.", false);
        window.setTimeout(function () {
          setPosting(false);
        }, POST_COOLDOWN_MS);
      }
    );
  }

  function postDeployComment() {
    if (isPosting) {
      return;
    }

    setPosting(true);

    var context = getCommentForm();
    if (context) {
      fillAndSubmit(context);
      return;
    }

    // Not rendered yet: scroll to the bottom, where the classic page keeps its comment box, and retry.
    scrollToBottomThen(function () {
      var lateContext = getCommentForm();
      if (!lateContext) {
        setPosting(false);
        showToast("Could not find the PR comment box.", true);
        return;
      }

      fillAndSubmit(lateContext);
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
