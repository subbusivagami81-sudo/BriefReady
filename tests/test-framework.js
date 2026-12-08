/**
 * Minimal deterministic test harness for BriefReady staged verification.
 */
(function (root) {
  'use strict';

  function createRunner(suiteName) {
    var results = [];

    function assert(condition, message) {
      if (!condition) {
        throw new Error(message || 'Assertion failed');
      }
    }

    function assertEqual(actual, expected, message) {
      if (actual !== expected) {
        throw new Error((message ? message + ': ' : '') + 'Expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
      }
    }

    function assertDeepEqual(actual, expected, message) {
      var a = JSON.stringify(actual);
      var b = JSON.stringify(expected);
      if (a !== b) {
        throw new Error((message ? message + ': ' : '') + 'Expected ' + b + ', got ' + a);
      }
    }

    function test(name, fn) {
      try {
        fn({ assert: assert, assertEqual: assertEqual, assertDeepEqual: assertDeepEqual });
        results.push({ name: name, passed: true, error: null });
      } catch (err) {
        results.push({ name: name, passed: false, error: err && err.message ? err.message : String(err) });
      }
    }

    function summarize() {
      var passed = results.filter(function (r) { return r.passed; }).length;
      var failed = results.length - passed;
      return {
        suite: suiteName,
        total: results.length,
        passed: passed,
        failed: failed,
        results: results
      };
    }

    function renderToDOM(containerId) {
      var summary = summarize();
      var el = typeof document !== 'undefined' ? document.getElementById(containerId || 'test-output') : null;
      if (el) {
        var lines = [
          'SUITE: ' + summary.suite,
          'TOTAL: ' + summary.total + ' | PASSED: ' + summary.passed + ' | FAILED: ' + summary.failed,
          '---'
        ];
        summary.results.forEach(function (r) {
          lines.push((r.passed ? '[PASS] ' : '[FAIL] ') + r.name + (r.error ? ' -> ' + r.error : ''));
        });
        el.textContent = lines.join('\n');
        el.setAttribute('data-status', summary.failed === 0 ? 'PASS' : 'FAIL');
      }
      return summary;
    }

    return {
      test: test,
      summarize: summarize,
      renderToDOM: renderToDOM
    };
  }

  root.BriefReadyTests = root.BriefReadyTests || {};
  root.BriefReadyTests.createRunner = createRunner;
})(typeof window !== 'undefined' ? window : globalThis);
