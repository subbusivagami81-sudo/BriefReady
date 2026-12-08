/**
 * BriefReady - Stage 4: Dashboard User Interface Controller
 *
 * Connects the UI DOM to Parser, DataModel, Analyzer, and Demos.
 * Uses safe DOM creation (no unsafe HTML injection) and inline editing controls.
 */
(function (root) {
  'use strict';

  var Parser = root.BriefReady.Parser;
  var DataModel = root.BriefReady.DataModel;
  var Analyzer = root.BriefReady.Analyzer;
  var Demos = root.BriefReady.Demos;

  var appState = null;
  var isInitialized = false;
  var activeView = 'builder'; // 'builder' | 'client'
  var activeHighlight = null; // { startOffset, endOffset }
  var editingIds = {
    req: null,
    deliv: null,
    question: null,
    decision: null,
    vague: null,
    conflict: null
  };
  var toastTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(message, isWarning) {
    var toast = $('status-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = 'status-toast' + (isWarning ? ' warning' : '');
    toast.hidden = false;
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(function () {
      toast.hidden = true;
    }, 3500);
  }

  function persistState() {
    var res = DataModel.saveToStorage(appState);
    var indicator = $('draft-status');
    if (indicator) {
      if (res.ok) {
        indicator.textContent = 'Draft saved';
        indicator.classList.remove('error');
      } else {
        indicator.textContent = 'Storage unavailable';
        indicator.classList.add('error');
      }
    }
    if (!res.ok) {
      showToast(res.error || 'Could not save draft to LocalStorage.', true);
    }
    return res;
  }

  function copyToClipboard(text, successMsg) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () {
        showToast(successMsg);
      }).catch(function () {
        fallbackCopy(text, successMsg);
      });
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(successMsg);
    } catch (e) {
      showToast('Clipboard copy failed in this browser.', true);
    }
  }

  function downloadTextFile(filename, content) {
    try {
      var blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('Downloaded ' + filename);
    } catch (e) {
      showToast('Could not download brief file.', true);
    }
  }

  function focusEvidence(startOffset, endOffset) {
    if (typeof startOffset !== 'number' || typeof endOffset !== 'number') return;
    activeHighlight = { startOffset: startOffset, endOffset: endOffset };
    renderEvidenceViewer();
    var mark = document.querySelector('#evidence-viewer .mark-evidence');
    if (mark && typeof mark.scrollIntoView === 'function') {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  /**
   * Renders the analyzed original text with segment-sliced highlights for both
   * vague wording (amber) and selected evidence (blue), safely handling overlaps.
   */
  function renderEvidenceViewer() {
    var container = $('evidence-viewer');
    if (!container) return;
    container.innerHTML = '';

    if (!appState.hasAnalyzed || !appState.analyzedRequestSnapshot) {
      var empty = document.createElement('p');
      empty.className = 'muted-empty';
      empty.textContent = 'Click Analyze Request to inspect source sentences, character offsets, and highlighted unclear wording.';
      container.appendChild(empty);
      return;
    }

    var text = appState.analyzedRequestSnapshot;
    var vagueList = Analyzer.getEffectiveVagueExpressions(appState);

    // Collect boundary points
    var boundaries = { 0: true };
    boundaries[text.length] = true;

    var vagueSpans = [];
    vagueList.forEach(function (v) {
      v.occurrences.forEach(function (occ) {
        if (occ.startOffset >= 0 && occ.endOffset <= text.length) {
          boundaries[occ.startOffset] = true;
          boundaries[occ.endOffset] = true;
          vagueSpans.push({
            start: occ.startOffset,
            end: occ.endOffset,
            reason: v.reason,
            resolved: v.resolved
          });
        }
      });
    });

    if (activeHighlight && activeHighlight.startOffset >= 0 && activeHighlight.endOffset <= text.length) {
      boundaries[activeHighlight.startOffset] = true;
      boundaries[activeHighlight.endOffset] = true;
    }

    var points = Object.keys(boundaries).map(function (n) { return Number(n); }).sort(function (a, b) { return a - b; });

    for (var i = 0; i < points.length - 1; i++) {
      var segStart = points[i];
      var segEnd = points[i + 1];
      if (segEnd <= segStart) continue;

      var segText = text.slice(segStart, segEnd);
      var isEvidence = activeHighlight && segStart >= activeHighlight.startOffset && segEnd <= activeHighlight.endOffset;
      var matchedVague = null;
      for (var v = 0; v < vagueSpans.length; v++) {
        if (segStart >= vagueSpans[v].start && segEnd <= vagueSpans[v].end) {
          matchedVague = vagueSpans[v];
          break;
        }
      }

      if (isEvidence || matchedVague) {
        var mark = document.createElement('mark');
        var classes = [];
        if (matchedVague && !matchedVague.resolved) classes.push('mark-vague');
        if (isEvidence) classes.push('mark-evidence');
        mark.className = classes.join(' ') || 'mark-vague';
        if (matchedVague) {
          mark.title = (matchedVague.resolved ? '[Clarified] ' : 'Unclear wording: ') + matchedVague.reason;
        }
        mark.textContent = segText;
        container.appendChild(mark);
      } else {
        container.appendChild(document.createTextNode(segText));
      }
    }
  }

  function renderIntakeNotice() {
    var notice = $('intake-notice');
    if (!notice) return;
    notice.innerHTML = '';

    if (DataModel.isRequestModifiedSinceAnalysis(appState)) {
      notice.className = 'notice-banner';
      notice.hidden = false;
      var msg = document.createElement('span');
      msg.textContent = 'Client request edited — click Analyze Request to refresh extracted evidence.';
      notice.appendChild(msg);
      return;
    }

    if (appState.analysisUpdatedNotice) {
      notice.className = 'notice-banner info';
      notice.hidden = false;
      var info = document.createElement('span');
      info.textContent = 'Analysis updated: extracted evidence has been refreshed from your revised client request.';
      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'btn btn-xs btn-secondary';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', function () {
        DataModel.dismissAnalysisUpdatedNotice(appState);
        persistState();
        renderIntakeNotice();
      });
      notice.appendChild(info);
      notice.appendChild(dismissBtn);
      return;
    }

    notice.hidden = true;
  }

  function renderSummaryCards(scores) {
    $('metric-completeness').textContent = scores.hasAnalyzed ? (scores.completeness + '%') : '0%';
    $('metric-completeness-sub').textContent = scores.resolvedDecisionsCount + '/5 baseline decisions';
    $('metric-completeness-bar').style.width = (scores.hasAnalyzed ? scores.completeness : 0) + '%';

    var riskBadge = $('metric-risk-badge');
    if (!scores.hasAnalyzed) {
      $('metric-risk').textContent = '—';
      riskBadge.textContent = 'Not analyzed';
      riskBadge.className = 'pill pill-neutral';
      $('metric-risk-sub').textContent = 'Formula: min(100, 10V + 8M)';
    } else {
      $('metric-risk').textContent = scores.riskScore + '/100';
      riskBadge.textContent = scores.riskLevel + ' Risk';
      riskBadge.className = 'pill ' + (scores.riskLevel === 'Low' ? 'pill-green' : (scores.riskLevel === 'Medium' ? 'pill-amber' : 'pill-red'));
      $('metric-risk-sub').textContent = 'V = ' + scores.V + ' vague · M = ' + scores.M + ' missing';
    }

    $('metric-confirmed').textContent = String(scores.confirmedCount);
    $('metric-confirmed-sub').textContent = scores.autoVerifiedCount + ' auto-extracted · ' + scores.manualOrEditedCount + ' manual/edited';

    $('metric-unresolved').textContent = String(scores.unresolvedDecisionsCount);
    $('metric-unresolved-sub').textContent = scores.requiresReviewCount + ' review · ' + scores.V + ' vague · ' + scores.unresolvedContradictionsCount + ' conflicts';
  }

  function makeBadge(text, className) {
    var span = document.createElement('span');
    span.className = 'pill ' + className;
    span.textContent = text;
    return span;
  }

  function makeEvidenceButton(label, startOffset, endOffset) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-xs btn-secondary';
    btn.textContent = label + ' [' + startOffset + '..' + endOffset + ']';
    btn.addEventListener('click', function () {
      focusEvidence(startOffset, endOffset);
    });
    return btn;
  }

  function renderRiskSection(scores) {
    var pill = $('risk-section-pill');
    pill.textContent = scores.riskLevel + ' (' + scores.riskScore + '/100)';
    pill.className = 'pill ' + (scores.riskLevel === 'Low' ? 'pill-green' : (scores.riskLevel === 'Medium' ? 'pill-amber' : 'pill-red'));

    var body = $('risk-analysis-body');
    body.innerHTML = '';

    var row = document.createElement('div');
    row.className = 'risk-metrics-row';

    var stats = [
      'Risk Score: ' + scores.riskScore + '/100 (' + scores.riskLevel + ')',
      'Distinct Unresolved Vague Terms (V): ' + scores.V,
      'Unresolved Baseline Decisions (M): ' + scores.M,
      'Project Completeness: ' + scores.completeness + '%'
    ];
    stats.forEach(function (txt) {
      var box = document.createElement('div');
      box.className = 'risk-stat';
      box.textContent = txt;
      row.appendChild(box);
    });

    var note = document.createElement('p');
    note.className = 'item-meta';
    note.style.margin = '0';
    note.textContent = 'Calculated via min(100, 10V + 8M). Resolving vague wording or baseline decisions updates risk without altering original extracted evidence.';

    body.appendChild(row);
    body.appendChild(note);
  }

  function renderConfirmedRequirements(reqs) {
    var confirmed = reqs.filter(function (r) { return r.classification === 'confirmed'; });
    $('count-confirmed').textContent = String(confirmed.length);
    var list = $('confirmed-list');
    list.innerHTML = '';

    if (confirmed.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'muted-empty';
      empty.textContent = 'No confirmed requirements yet. Only explicitly stated or user-confirmed items appear here.';
      list.appendChild(empty);
      return;
    }

    confirmed.forEach(function (r) {
      var li = document.createElement('li');
      li.className = 'item-card status-confirmed';

      var top = document.createElement('div');
      top.className = 'item-top';

      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = r.text;

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      badges.appendChild(makeBadge(r.category, 'pill-neutral'));

      if (r.isAutoVerified) {
        badges.appendChild(makeBadge('Auto-Extracted (' + r.confidence + ')', 'pill-green'));
      } else if (r.editStatus === 'user_confirmed') {
        badges.appendChild(makeBadge('User-Confirmed', 'pill-blue'));
      } else if (r.editStatus === 'manually_edited') {
        badges.appendChild(makeBadge('Manually Edited', 'pill-blue'));
      } else {
        badges.appendChild(makeBadge('Manually Added', 'pill-blue'));
      }

      top.appendChild(title);
      top.appendChild(badges);
      li.appendChild(top);

      if (r.editStatus === 'manually_edited' && r.originalText) {
        var origNote = document.createElement('div');
        origNote.className = 'item-meta';
        origNote.textContent = 'Original extracted label: "' + r.originalText + '"';
        li.appendChild(origNote);
      }

      if (r.sourceSentence) {
        var quote = document.createElement('div');
        quote.className = 'evidence-quote';
        quote.textContent = 'Source: "' + r.sourceSentence + '"';
        li.appendChild(quote);
      }

      if (editingIds.req === r.id) {
        var editRow = document.createElement('div');
        editRow.className = 'inline-edit-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.value = r.text;
        input.setAttribute('aria-label', 'Edit requirement text');
        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-xs btn-primary';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', function () {
          if (r.editStatus === 'manually_added') {
            DataModel.editManualRequirement(appState, r.id, input.value);
          } else {
            DataModel.editExtractedRequirement(appState, r.id, input.value, r.category);
          }
          editingIds.req = null;
          persistState();
          renderAll();
        });
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-xs btn-secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function () {
          editingIds.req = null;
          renderAll();
        });
        editRow.appendChild(input);
        editRow.appendChild(saveBtn);
        editRow.appendChild(cancelBtn);
        li.appendChild(editRow);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';

      if (r.sourceSentence && typeof r.startOffset === 'number') {
        actions.appendChild(makeEvidenceButton('Highlight Evidence', r.startOffset, r.endOffset));
      }

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-xs btn-secondary';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', function () {
        editingIds.req = r.id;
        renderAll();
      });
      actions.appendChild(editBtn);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-xs btn-danger-ghost';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', function () {
        if (r.editStatus === 'manually_added') {
          DataModel.deleteManualRequirement(appState, r.id);
        } else {
          DataModel.deleteExtractedRequirement(appState, r.id);
        }
        persistState();
        renderAll();
      });
      actions.appendChild(delBtn);

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderRequiresReview(reqs) {
    var review = reqs.filter(function (r) { return r.classification === 'requires_review'; });
    $('count-review').textContent = String(review.length);
    var list = $('review-list');
    list.innerHTML = '';

    if (review.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'muted-empty';
      empty.textContent = 'No low-confidence or negated items awaiting review.';
      list.appendChild(empty);
      return;
    }

    review.forEach(function (r) {
      var li = document.createElement('li');
      li.className = 'item-card status-review';

      var top = document.createElement('div');
      top.className = 'item-top';

      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = r.text;

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      badges.appendChild(makeBadge(r.isNegated ? 'Negated / Exclusion' : 'Low Confidence', 'pill-amber'));
      badges.appendChild(makeBadge(r.category, 'pill-neutral'));
      top.appendChild(title);
      top.appendChild(badges);
      li.appendChild(top);

      var reason = document.createElement('div');
      reason.className = 'item-meta';
      reason.textContent = r.reason;
      li.appendChild(reason);

      if (r.sourceSentence) {
        var quote = document.createElement('div');
        quote.className = 'evidence-quote';
        quote.textContent = 'Source: "' + r.sourceSentence + '"';
        li.appendChild(quote);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';

      if (typeof r.startOffset === 'number') {
        actions.appendChild(makeEvidenceButton('Highlight Evidence', r.startOffset, r.endOffset));
      }

      var confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-xs btn-primary';
      confirmBtn.textContent = 'Confirm into Scope';
      confirmBtn.addEventListener('click', function () {
        DataModel.confirmReviewRequirement(appState, r.id);
        persistState();
        renderAll();
        showToast('Marked as User-Confirmed (distinct from auto-extracted).');
      });
      actions.appendChild(confirmBtn);

      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'btn btn-xs btn-danger-ghost';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', function () {
        DataModel.deleteExtractedRequirement(appState, r.id);
        persistState();
        renderAll();
      });
      actions.appendChild(dismissBtn);

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderUnclearWording(vagueList) {
    var unresolvedCount = vagueList.filter(function (v) { return !v.resolved; }).length;
    $('count-unclear').textContent = unresolvedCount + ' unresolved';
    var list = $('unclear-list');
    list.innerHTML = '';

    if (vagueList.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'muted-empty';
      empty.textContent = 'No unclear or subjective wording detected.';
      list.appendChild(empty);
      return;
    }

    vagueList.forEach(function (v) {
      var li = document.createElement('li');
      li.className = 'item-card ' + (v.resolved ? 'status-confirmed' : 'status-review');

      var top = document.createElement('div');
      top.className = 'item-top';

      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = '"' + v.term + '" (' + v.occurrences.length + ' occurrence' + (v.occurrences.length > 1 ? 's' : '') + ')';

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      badges.appendChild(makeBadge(v.resolved ? 'Clarified' : 'Needs Clarification', v.resolved ? 'pill-green' : 'pill-amber'));
      top.appendChild(title);
      top.appendChild(badges);
      li.appendChild(top);

      var reason = document.createElement('div');
      reason.className = 'item-meta';
      reason.textContent = v.reason;
      li.appendChild(reason);

      if (v.resolved && v.clarificationNote) {
        var note = document.createElement('div');
        note.className = 'evidence-quote';
        note.textContent = 'Clarification note: ' + v.clarificationNote;
        li.appendChild(note);
      }

      if (editingIds.vague === v.canonicalTerm) {
        var editRow = document.createElement('div');
        editRow.className = 'inline-edit-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Enter client clarification (e.g., minimalist white theme)...';
        input.value = v.clarificationNote || '';
        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-xs btn-primary';
        saveBtn.textContent = 'Save Clarification';
        saveBtn.addEventListener('click', function () {
          DataModel.resolveVagueTerm(appState, v.canonicalTerm, input.value);
          editingIds.vague = null;
          persistState();
          renderAll();
        });
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-xs btn-secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function () {
          editingIds.vague = null;
          renderAll();
        });
        editRow.appendChild(input);
        editRow.appendChild(saveBtn);
        editRow.appendChild(cancelBtn);
        li.appendChild(editRow);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';

      v.occurrences.forEach(function (occ, idx) {
        actions.appendChild(makeEvidenceButton('Highlight #' + (idx + 1), occ.startOffset, occ.endOffset));
      });

      if (!v.resolved) {
        var clarifyBtn = document.createElement('button');
        clarifyBtn.type = 'button';
        clarifyBtn.className = 'btn btn-xs btn-primary';
        clarifyBtn.textContent = 'Mark Clarified';
        clarifyBtn.addEventListener('click', function () {
          editingIds.vague = v.canonicalTerm;
          renderAll();
        });
        actions.appendChild(clarifyBtn);
      } else {
        var reopenBtn = document.createElement('button');
        reopenBtn.type = 'button';
        reopenBtn.className = 'btn btn-xs btn-secondary';
        reopenBtn.textContent = 'Reopen';
        reopenBtn.addEventListener('click', function () {
          DataModel.unresolveVagueTerm(appState, v.canonicalTerm);
          persistState();
          renderAll();
        });
        actions.appendChild(reopenBtn);
      }

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderMissingDecisions(decisions) {
    var missingCount = decisions.filter(function (d) { return d.status !== 'resolved'; }).length;
    $('count-missing').textContent = missingCount + ' [TBD]';
    var list = $('missing-list');
    list.innerHTML = '';

    decisions.forEach(function (d) {
      var li = document.createElement('li');
      li.className = 'item-card ' + (d.status === 'resolved' ? 'status-confirmed' : 'status-missing');

      var top = document.createElement('div');
      top.className = 'item-top';

      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = d.category;

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      if (d.status === 'resolved') {
        badges.appendChild(makeBadge(d.editStatus === 'manual_decision' ? 'Manual Decision' : 'Resolved from Request', d.editStatus === 'manual_decision' ? 'pill-blue' : 'pill-green'));
      } else {
        badges.appendChild(makeBadge('[TBD] Missing', 'pill-grey'));
      }
      top.appendChild(title);
      top.appendChild(badges);
      li.appendChild(top);

      var detail = document.createElement('div');
      detail.className = 'item-meta';
      detail.textContent = d.detail;
      li.appendChild(detail);

      if (editingIds.decision === d.category) {
        var editRow = document.createElement('div');
        editRow.className = 'inline-edit-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Enter confirmed decision for ' + d.category + '...';
        input.value = d.status === 'resolved' && d.editStatus === 'manual_decision' ? d.detail : '';
        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-xs btn-primary';
        saveBtn.textContent = 'Save Decision';
        saveBtn.addEventListener('click', function () {
          if (input.value.trim()) {
            DataModel.resolveMissingDecision(appState, d.category, input.value);
            editingIds.decision = null;
            persistState();
            renderAll();
          } else {
            showToast('Please enter a decision before saving.', true);
            input.focus();
          }
        });
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-xs btn-secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function () {
          editingIds.decision = null;
          renderAll();
        });
        editRow.appendChild(input);
        editRow.appendChild(saveBtn);
        editRow.appendChild(cancelBtn);
        li.appendChild(editRow);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';

      if (d.evidenceText && typeof d.startOffset === 'number') {
        actions.appendChild(makeEvidenceButton('Highlight Evidence', d.startOffset, d.endOffset));
      }

      var setBtn = document.createElement('button');
      setBtn.type = 'button';
      setBtn.className = 'btn btn-xs btn-secondary';
      setBtn.textContent = d.status === 'resolved' ? 'Update Decision' : 'Specify Decision';
      setBtn.addEventListener('click', function () {
        editingIds.decision = d.category;
        renderAll();
      });
      actions.appendChild(setBtn);

      if (d.editStatus === 'manual_decision' && appState.manualEdits.resolvedDecisions[d.category]) {
        var clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'btn btn-xs btn-danger-ghost';
        clearBtn.textContent = 'Revert to [TBD]';
        clearBtn.addEventListener('click', function () {
          DataModel.unresolveMissingDecision(appState, d.category);
          persistState();
          renderAll();
        });
        actions.appendChild(clearBtn);
      }

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderContradictions(contradictions) {
    var unresolved = contradictions.filter(function (c) { return !c.resolved; }).length;
    $('count-contradictions').textContent = String(unresolved);
    var list = $('contradictions-list');
    list.innerHTML = '';

    if (contradictions.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'muted-empty';
      empty.textContent = 'No contradictory statements detected.';
      list.appendChild(empty);
      return;
    }

    contradictions.forEach(function (c) {
      var li = document.createElement('li');
      li.className = 'item-card ' + (c.resolved ? 'status-confirmed' : 'status-conflict');

      var top = document.createElement('div');
      top.className = 'item-top';

      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = c.summary;

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      badges.appendChild(makeBadge(c.resolved ? 'Resolved' : 'Conflict Detected', c.resolved ? 'pill-green' : 'pill-red'));
      top.appendChild(title);
      top.appendChild(badges);
      li.appendChild(top);

      var detail = document.createElement('div');
      detail.className = 'item-meta';
      detail.textContent = c.detail;
      li.appendChild(detail);

      var quoteA = document.createElement('div');
      quoteA.className = 'evidence-quote';
      quoteA.textContent = 'Statement A: "' + c.evidenceA.text + '"';
      li.appendChild(quoteA);

      var quoteB = document.createElement('div');
      quoteB.className = 'evidence-quote';
      quoteB.textContent = 'Statement B: "' + c.evidenceB.text + '"';
      li.appendChild(quoteB);

      if (c.resolved && c.resolutionNote) {
        var note = document.createElement('div');
        note.className = 'item-meta';
        note.textContent = 'Resolution: ' + c.resolutionNote;
        li.appendChild(note);
      }

      if (editingIds.conflict === c.id) {
        var editRow = document.createElement('div');
        editRow.className = 'inline-edit-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Record which statement the client confirmed...';
        input.value = c.resolutionNote || '';
        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-xs btn-primary';
        saveBtn.textContent = 'Save Resolution';
        saveBtn.addEventListener('click', function () {
          DataModel.resolveContradiction(appState, c.id, input.value);
          editingIds.conflict = null;
          persistState();
          renderAll();
        });
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-xs btn-secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function () {
          editingIds.conflict = null;
          renderAll();
        });
        editRow.appendChild(input);
        editRow.appendChild(saveBtn);
        editRow.appendChild(cancelBtn);
        li.appendChild(editRow);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';
      actions.appendChild(makeEvidenceButton('Evidence A', c.evidenceA.startOffset, c.evidenceA.endOffset));
      actions.appendChild(makeEvidenceButton('Evidence B', c.evidenceB.startOffset, c.evidenceB.endOffset));

      if (!c.resolved) {
        var resBtn = document.createElement('button');
        resBtn.type = 'button';
        resBtn.className = 'btn btn-xs btn-primary';
        resBtn.textContent = 'Mark Resolved';
        resBtn.addEventListener('click', function () {
          editingIds.conflict = c.id;
          renderAll();
        });
        actions.appendChild(resBtn);
      } else {
        var reopenBtn = document.createElement('button');
        reopenBtn.type = 'button';
        reopenBtn.className = 'btn btn-xs btn-secondary';
        reopenBtn.textContent = 'Reopen';
        reopenBtn.addEventListener('click', function () {
          DataModel.unresolveContradiction(appState, c.id);
          persistState();
          renderAll();
        });
        actions.appendChild(reopenBtn);
      }

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderDeliverables(deliverables) {
    $('count-deliverables').textContent = String(deliverables.length);
    var list = $('deliverables-list');
    list.innerHTML = '';

    if (deliverables.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'muted-empty';
      empty.textContent = 'No deliverables generated yet.';
      list.appendChild(empty);
      return;
    }

    deliverables.forEach(function (d) {
      var li = document.createElement('li');
      li.className = 'item-card';

      var row = document.createElement('div');
      row.className = 'deliverable-row';

      var label = document.createElement('label');
      label.className = 'deliverable-label' + (d.checked ? ' checked' : '');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(d.checked);
      cb.addEventListener('change', function () {
        if (d.isManual) {
          DataModel.editManualDeliverable(appState, d.id, null, cb.checked);
        } else {
          DataModel.setDeliverableOverride(appState, d.id, { checked: cb.checked });
        }
        persistState();
        renderAll();
      });

      var span = document.createElement('span');
      span.textContent = d.text;
      label.appendChild(cb);
      label.appendChild(span);

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      if (d.isTbd) {
        badges.appendChild(makeBadge('[TBD]', 'pill-amber'));
      } else if (d.editStatus === 'manually_added' || d.editStatus === 'manually_edited') {
        badges.appendChild(makeBadge('Manual', 'pill-blue'));
      }

      row.appendChild(label);
      row.appendChild(badges);
      li.appendChild(row);

      if (editingIds.deliv === d.id) {
        var editRow = document.createElement('div');
        editRow.className = 'inline-edit-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.value = d.text;
        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-xs btn-primary';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', function () {
          if (d.isManual) {
            DataModel.editManualDeliverable(appState, d.id, input.value);
          } else {
            DataModel.setDeliverableOverride(appState, d.id, { editedText: input.value, editStatus: 'manually_edited' });
          }
          editingIds.deliv = null;
          persistState();
          renderAll();
        });
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-xs btn-secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function () {
          editingIds.deliv = null;
          renderAll();
        });
        editRow.appendChild(input);
        editRow.appendChild(saveBtn);
        editRow.appendChild(cancelBtn);
        li.appendChild(editRow);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';
      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-xs btn-secondary';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', function () {
        editingIds.deliv = d.id;
        renderAll();
      });
      actions.appendChild(editBtn);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-xs btn-danger-ghost';
      delBtn.textContent = 'Remove';
      delBtn.addEventListener('click', function () {
        if (d.isManual) {
          DataModel.deleteManualDeliverable(appState, d.id);
        } else {
          DataModel.setDeliverableOverride(appState, d.id, { deleted: true });
        }
        persistState();
        renderAll();
      });
      actions.appendChild(delBtn);

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderQuestions(questions) {
    var unanswered = questions.filter(function (q) { return !q.answered; }).length;
    $('count-questions').textContent = unanswered + ' open';
    var list = $('questions-list');
    list.innerHTML = '';

    if (questions.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'muted-empty';
      empty.textContent = 'No clarification questions needed.';
      list.appendChild(empty);
      return;
    }

    questions.forEach(function (q, idx) {
      var li = document.createElement('li');
      li.className = 'item-card ' + (q.answered ? 'status-confirmed' : 'status-missing');

      var top = document.createElement('div');
      top.className = 'item-top';

      var title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = (idx + 1) + '. ' + q.text;

      var badges = document.createElement('div');
      badges.className = 'item-badges';
      badges.appendChild(makeBadge(q.sourceLabel, 'pill-neutral'));
      if (q.answered) {
        badges.appendChild(makeBadge('Answered', 'pill-green'));
      }
      top.appendChild(title);
      top.appendChild(badges);
      li.appendChild(top);

      if (q.answered && q.answerText) {
        var ans = document.createElement('div');
        ans.className = 'evidence-quote';
        ans.textContent = 'Answer: ' + q.answerText;
        li.appendChild(ans);
      }

      if (editingIds.question === q.id) {
        var editRow = document.createElement('div');
        editRow.className = 'inline-edit-row';
        var input = document.createElement('input');
        input.type = 'text';
        input.value = q.text;
        var saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-xs btn-primary';
        saveBtn.textContent = 'Save Question';
        saveBtn.addEventListener('click', function () {
          if (q.editStatus === 'manually_added') {
            DataModel.editManualQuestion(appState, q.id, { text: input.value });
          } else {
            DataModel.setQuestionEdit(appState, q.id, { editedText: input.value });
          }
          editingIds.question = null;
          persistState();
          renderAll();
        });
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-xs btn-secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', function () {
          editingIds.question = null;
          renderAll();
        });
        editRow.appendChild(input);
        editRow.appendChild(saveBtn);
        editRow.appendChild(cancelBtn);
        li.appendChild(editRow);
      }

      var actions = document.createElement('div');
      actions.className = 'item-actions';

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-xs btn-secondary';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', function () {
        editingIds.question = q.id;
        renderAll();
      });
      actions.appendChild(editBtn);

      var ansBtn = document.createElement('button');
      ansBtn.type = 'button';
      ansBtn.className = 'btn btn-xs btn-secondary';
      ansBtn.textContent = q.answered ? 'Mark Unanswered' : 'Mark Answered';
      ansBtn.addEventListener('click', function () {
        if (q.editStatus === 'manually_added') {
          DataModel.editManualQuestion(appState, q.id, { answered: !q.answered });
        } else {
          DataModel.setQuestionEdit(appState, q.id, { answered: !q.answered });
        }
        persistState();
        renderAll();
      });
      actions.appendChild(ansBtn);

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-xs btn-danger-ghost';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', function () {
        if (q.editStatus === 'manually_added') {
          DataModel.deleteManualQuestion(appState, q.id);
        } else {
          DataModel.setQuestionEdit(appState, q.id, { deleted: true });
        }
        persistState();
        renderAll();
      });
      actions.appendChild(delBtn);

      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderViewToggle() {
    var builderBtn = $('tab-builder-view');
    var clientBtn = $('tab-client-view');
    var builderEl = $('builder-view');
    var clientEl = $('client-view');

    var isBuilder = activeView === 'builder';
    builderBtn.classList.toggle('active', isBuilder);
    builderBtn.setAttribute('aria-selected', String(isBuilder));
    clientBtn.classList.toggle('active', !isBuilder);
    clientBtn.setAttribute('aria-selected', String(!isBuilder));

    builderEl.hidden = !isBuilder;
    clientEl.hidden = isBuilder;

    if (!isBuilder) {
      $('client-message-preview').textContent = appState.hasAnalyzed
        ? Analyzer.generateClientClarificationMessage(appState)
        : 'Analyze a client request first to generate the client clarification message.';
    }
  }

  function renderAll() {
    var input = $('request-input');
    if (input && input.value !== appState.originalRequest) {
      input.value = appState.originalRequest;
    }

    var scores = Analyzer.computeScores(appState);
    renderSummaryCards(scores);
    renderIntakeNotice();
    renderEvidenceViewer();
    renderViewToggle();

    var emptyBrief = $('empty-brief-state');
    var builderSections = $('builder-sections');
    if (!appState.hasAnalyzed) {
      emptyBrief.hidden = false;
      builderSections.hidden = true;
      return;
    }

    emptyBrief.hidden = true;
    builderSections.hidden = false;

    renderRiskSection(scores);
    renderConfirmedRequirements(Analyzer.getEffectiveRequirements(appState));
    renderRequiresReview(Analyzer.getEffectiveRequirements(appState));
    renderUnclearWording(Analyzer.getEffectiveVagueExpressions(appState));
    renderMissingDecisions(Analyzer.getEffectiveMissingDecisions(appState));
    renderContradictions(Analyzer.getEffectiveContradictions(appState));
    renderDeliverables(Analyzer.getEffectiveDeliverables(appState));
    renderQuestions(Analyzer.getEffectiveQuestions(appState));
  }

  function bindEvents() {
    var input = $('request-input');
    input.addEventListener('input', function () {
      DataModel.updateOriginalRequestDraft(appState, input.value);
      persistState();
      renderIntakeNotice();
    });

    // Demo buttons populate input only (user clicks Analyze Request to run parser)
    var demoButtons = document.querySelectorAll('.demo-btn');
    for (var i = 0; i < demoButtons.length; i++) {
      demoButtons[i].addEventListener('click', function (ev) {
        var key = ev.currentTarget.getAttribute('data-demo');
        if (Demos[key]) {
          activeHighlight = null;
          DataModel.updateOriginalRequestDraft(appState, Demos[key].text);
          input.value = Demos[key].text;
          persistState();
          renderIntakeNotice();
          showToast('Loaded "' + Demos[key].label + '" demo. Click Analyze Request to parse.');
        }
      });
    }

    $('btn-analyze').addEventListener('click', function () {
      var raw = input.value;
      if (!raw || !raw.trim()) {
        showToast('Please enter or load a client request before analyzing.', true);
        input.focus();
        return;
      }
      activeHighlight = null;
      editingIds = { req: null, deliv: null, question: null, decision: null, vague: null, conflict: null };
      DataModel.analyzeRequest(appState, raw, Parser);
      persistState();
      renderAll();
      showToast(appState.analysisUpdatedNotice ? 'Analysis updated from revised request.' : 'Request analyzed.');
    });

    $('btn-clear-input').addEventListener('click', function () {
      activeHighlight = null;
      DataModel.updateOriginalRequestDraft(appState, '');
      input.value = '';
      persistState();
      renderIntakeNotice();
      showToast('Input cleared.');
    });

    $('btn-clear-draft').addEventListener('click', function () {
      activeHighlight = null;
      editingIds = { req: null, deliv: null, question: null, decision: null, vague: null, conflict: null };
      appState = DataModel.createEmptyState();
      DataModel.clearStorage();
      var indicator = $('draft-status');
      if (indicator) {
        indicator.textContent = 'Draft cleared';
        indicator.classList.remove('error');
      }
      renderAll();
      showToast('Saved draft cleared.');
    });

    $('btn-reset').addEventListener('click', function () {
      activeHighlight = null;
      editingIds = { req: null, deliv: null, question: null, decision: null, vague: null, conflict: null };
      if (appState.hasAnalyzed) {
        if (!appState.originalRequest.trim()) {
          appState = DataModel.resetAnalysisState(appState, true);
        } else if (appState.originalRequest === appState.analyzedRequestSnapshot) {
          // Restore untouched extracted baseline without re-running parser
          appState.manualEdits = DataModel.createEmptyState().manualEdits;
          appState.analysisUpdatedNotice = false;
        } else {
          var keepText = appState.originalRequest;
          appState = DataModel.resetAnalysisState(appState, true);
          DataModel.analyzeRequest(appState, keepText, Parser);
        }
        persistState();
        renderAll();
        showToast('Manual edits reset to extracted baseline.');
      } else {
        appState = DataModel.createEmptyState();
        persistState();
        renderAll();
      }
    });

    $('tab-builder-view').addEventListener('click', function () {
      activeView = 'builder';
      renderViewToggle();
    });

    $('tab-client-view').addEventListener('click', function () {
      activeView = 'client';
      renderViewToggle();
    });

    $('btn-copy-markdown').addEventListener('click', function () {
      if (!appState.hasAnalyzed) {
        showToast('Analyze a request first to copy the brief.', true);
        return;
      }
      copyToClipboard(Analyzer.generateMarkdownBrief(appState), 'Full Markdown brief copied.');
    });

    $('btn-copy-questions').addEventListener('click', function () {
      if (!appState.hasAnalyzed) {
        showToast('Analyze a request first to copy client questions.', true);
        return;
      }
      copyToClipboard(Analyzer.generateClientQuestionsText(appState), 'Client questions copied.');
    });

    $('btn-copy-client-msg').addEventListener('click', function () {
      if (!appState.hasAnalyzed) {
        showToast('Analyze a request first to copy the client message.', true);
        return;
      }
      copyToClipboard(Analyzer.generateClientClarificationMessage(appState), 'Client clarification message copied.');
    });

    $('btn-copy-client-view').addEventListener('click', function () {
      if (!appState.hasAnalyzed) {
        showToast('Analyze a request first to copy the client message.', true);
        return;
      }
      copyToClipboard(Analyzer.generateClientClarificationMessage(appState), 'Client clarification message copied.');
    });

    $('btn-download-brief').addEventListener('click', function () {
      if (!appState.hasAnalyzed) {
        showToast('Analyze a request first to download the brief.', true);
        return;
      }
      downloadTextFile('briefready-project-brief.md', Analyzer.generateMarkdownBrief(appState));
    });

    $('add-requirement-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var textEl = $('new-req-text');
      var catEl = $('new-req-category');
      if (!textEl.value.trim()) {
        showToast('Enter a requirement description before adding.', true);
        textEl.focus();
        return;
      }
      DataModel.addManualRequirement(appState, textEl.value, catEl.value);
      textEl.value = '';
      persistState();
      renderAll();
    });

    $('add-deliverable-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var textEl = $('new-deliverable-text');
      if (!textEl.value.trim()) {
        showToast('Enter a deliverable item before adding.', true);
        textEl.focus();
        return;
      }
      DataModel.addManualDeliverable(appState, textEl.value);
      textEl.value = '';
      persistState();
      renderAll();
    });

    $('add-question-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var textEl = $('new-question-text');
      if (!textEl.value.trim()) {
        showToast('Enter a client question before adding.', true);
        textEl.focus();
        return;
      }
      DataModel.addManualQuestion(appState, textEl.value);
      textEl.value = '';
      persistState();
      renderAll();
    });
  }

  function init() {
    if (isInitialized) return;
    isInitialized = true;
    var loadRes = DataModel.loadFromStorage();
    appState = loadRes.state;
    var indicator = $('draft-status');
    if (indicator) {
      if (!loadRes.ok) {
        indicator.textContent = 'Storage warning';
        indicator.classList.add('error');
        showToast(loadRes.error, true);
      } else if (loadRes.restored) {
        indicator.textContent = 'Draft restored';
      } else {
        indicator.textContent = 'Draft ready';
      }
    }
    bindEvents();
    renderAll();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  root.BriefReady = root.BriefReady || {};
  root.BriefReady.UI = {
    init: init,
    getState: function () { return appState; },
    renderAll: renderAll
  };
})(typeof window !== 'undefined' ? window : globalThis);
