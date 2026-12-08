/**
 * BriefReady - Stage 3: Classification, Scoring, Deliverables & Export Analyzer
 *
 * Computes effective views, completeness, scope risk, deliverables checklists,
 * clarification questions, Markdown briefs, and client-safe messages purely
 * from `state.extracted` + `state.manualEdits` without mutating extracted evidence.
 */
(function (root) {
  'use strict';

  function getEffectiveRequirements(state) {
    var edits = (state.manualEdits && state.manualEdits.requirementEdits) || {};
    var added = (state.manualEdits && state.manualEdits.addedRequirements) || [];
    var result = [];

    var extracted = (state.extracted && state.extracted.requirements) || [];
    for (var i = 0; i < extracted.length; i++) {
      var r = extracted[i];
      var edit = edits[r.id];
      if (edit && edit.status === 'deleted') {
        continue;
      }

      if (edit && edit.status === 'modified') {
        result.push({
          id: r.id,
          text: edit.editedText,
          originalText: r.text,
          category: edit.editedCategory || r.category,
          classification: edit.confirmedByUser ? 'confirmed' : r.classification,
          originalClassification: r.classification,
          editStatus: 'manually_edited',
          isAutoVerified: false,
          confidence: r.confidence,
          confidenceScore: r.confidenceScore,
          isNegated: r.isNegated,
          reason: r.reason,
          sourceSentence: r.sourceSentence,
          startOffset: r.startOffset,
          endOffset: r.endOffset
        });
      } else if (edit && edit.status === 'user_confirmed') {
        result.push({
          id: r.id,
          text: edit.editedText || r.text,
          originalText: r.text,
          category: edit.editedCategory || r.category,
          classification: 'confirmed',
          originalClassification: r.classification,
          editStatus: 'user_confirmed',
          isAutoVerified: false,
          confidence: r.confidence,
          confidenceScore: r.confidenceScore,
          isNegated: r.isNegated,
          reason: r.reason,
          sourceSentence: r.sourceSentence,
          startOffset: r.startOffset,
          endOffset: r.endOffset
        });
      } else {
        result.push({
          id: r.id,
          text: r.text,
          originalText: r.text,
          category: r.category,
          classification: r.classification,
          originalClassification: r.classification,
          editStatus: 'auto_extracted',
          isAutoVerified: r.classification === 'confirmed',
          confidence: r.confidence,
          confidenceScore: r.confidenceScore,
          isNegated: r.isNegated,
          reason: r.reason,
          sourceSentence: r.sourceSentence,
          startOffset: r.startOffset,
          endOffset: r.endOffset
        });
      }
    }

    for (var j = 0; j < added.length; j++) {
      var m = added[j];
      result.push({
        id: m.id,
        text: m.text,
        originalText: null,
        category: m.category || 'Feature',
        classification: 'confirmed',
        originalClassification: null,
        editStatus: 'manually_added',
        isAutoVerified: false,
        confidence: null,
        confidenceScore: null,
        isNegated: false,
        reason: 'Manually added by user.',
        sourceSentence: null,
        startOffset: null,
        endOffset: null
      });
    }

    return result;
  }

  function getDeletedExtractedRequirements(state) {
    var edits = (state.manualEdits && state.manualEdits.requirementEdits) || {};
    var extracted = (state.extracted && state.extracted.requirements) || [];
    return extracted.filter(function (r) {
      return edits[r.id] && edits[r.id].status === 'deleted';
    });
  }

  function getEffectiveVagueExpressions(state) {
    var resolvedMap = (state.manualEdits && state.manualEdits.resolvedVagueTerms) || {};
    var vagueList = (state.extracted && state.extracted.vagueExpressions) || [];

    return vagueList.map(function (v) {
      var res = resolvedMap[v.canonicalTerm];
      return {
        id: v.id,
        term: v.term,
        canonicalTerm: v.canonicalTerm,
        reason: v.reason,
        occurrences: v.occurrences,
        resolved: Boolean(res && res.resolved),
        clarificationNote: res ? res.clarificationNote : ''
      };
    });
  }

  function getEffectiveMissingDecisions(state) {
    var base = (state.extracted && state.extracted.missingDecisions) || [];
    var manualDecisions = (state.manualEdits && state.manualEdits.resolvedDecisions) || {};
    var effectiveReqs = getEffectiveRequirements(state);

    return base.map(function (d) {
      var manual = manualDecisions[d.category];
      if (manual && manual.resolved) {
        return {
          id: d.id,
          category: d.category,
          status: 'resolved',
          editStatus: 'manual_decision',
          evidenceText: d.evidenceText,
          startOffset: d.startOffset,
          endOffset: d.endOffset,
          detail: manual.value
        };
      }

      // Check if user manually added or user-confirmed a Page or Feature
      if (d.status !== 'resolved' && (d.category === 'Pages' || d.category === 'Features')) {
        var matchingConfirmed = effectiveReqs.filter(function (r) {
          if (r.classification !== 'confirmed') return false;
          if (d.category === 'Pages') return r.category === 'Page';
          return r.category === 'Feature' || r.category === 'Integration';
        });
        if (matchingConfirmed.length > 0) {
          return {
            id: d.id,
            category: d.category,
            status: 'resolved',
            editStatus: 'manual_decision',
            evidenceText: matchingConfirmed[0].sourceSentence,
            startOffset: matchingConfirmed[0].startOffset,
            endOffset: matchingConfirmed[0].endOffset,
            detail: matchingConfirmed.map(function (item) { return item.text; }).join(', ')
          };
        }
      }

      // If all extracted confirmed requirements in Pages/Features were deleted by user,
      // reflect missing status without mutating extracted evidence.
      if (d.status === 'resolved' && (d.category === 'Pages' || d.category === 'Features')) {
        var activeInCategory = effectiveReqs.filter(function (r) {
          if (r.classification !== 'confirmed') return false;
          if (d.category === 'Pages') return r.category === 'Page';
          return r.category === 'Feature' || r.category === 'Integration';
        });
        if (activeInCategory.length === 0) {
          return {
            id: d.id,
            category: d.category,
            status: 'missing',
            editStatus: 'manual_decision',
            evidenceText: d.evidenceText,
            startOffset: d.startOffset,
            endOffset: d.endOffset,
            detail: '[TBD] — Previously extracted items were removed; confirm ' + d.category.toLowerCase() + '.'
          };
        }
      }

      return {
        id: d.id,
        category: d.category,
        status: d.status,
        editStatus: 'auto_extracted',
        evidenceText: d.evidenceText,
        startOffset: d.startOffset,
        endOffset: d.endOffset,
        detail: d.detail
      };
    });
  }

  function getEffectiveContradictions(state) {
    var resolvedMap = (state.manualEdits && state.manualEdits.resolvedContradictions) || {};
    var list = (state.extracted && state.extracted.contradictions) || [];

    return list.map(function (c) {
      var res = resolvedMap[c.id];
      return {
        id: c.id,
        summary: c.summary,
        detail: c.detail,
        evidenceA: c.evidenceA,
        evidenceB: c.evidenceB,
        resolved: Boolean(res && res.resolved),
        resolutionNote: res ? res.resolutionNote : ''
      };
    });
  }

  function getEffectiveDeliverables(state) {
    var overrides = (state.manualEdits && state.manualEdits.deliverableOverrides) || {};
    var added = (state.manualEdits && state.manualEdits.addedDeliverables) || [];
    var reqs = getEffectiveRequirements(state);
    var decisions = getEffectiveMissingDecisions(state);
    var list = [];

    // 1. Deliverables from confirmed/manual requirements
    reqs.forEach(function (r) {
      if (r.classification !== 'confirmed') return;
      var delivId = 'deliv-' + r.id;
      var ov = overrides[delivId];
      if (ov && ov.deleted) return;

      list.push({
        id: delivId,
        text: (ov && ov.editedText) ? ov.editedText : r.text,
        checked: Boolean(ov && ov.checked),
        isTbd: false,
        editStatus: (ov && ov.editedText) ? 'manually_edited' : r.editStatus,
        sourceReqId: r.id,
        isManual: r.editStatus === 'manually_added'
      });
    });

    // 2. [TBD] deliverables for uncertain requires_review items (non-negated)
    reqs.forEach(function (r) {
      if (r.classification !== 'requires_review' || r.isNegated) return;
      var tbdId = 'deliv-tbd-' + r.id;
      var ov = overrides[tbdId];
      if (ov && ov.deleted) return;

      list.push({
        id: tbdId,
        text: (ov && ov.editedText) ? ov.editedText : ('[TBD] Clarify & confirm: ' + r.text),
        checked: Boolean(ov && ov.checked),
        isTbd: !(ov && ov.editedText),
        editStatus: (ov && ov.editedText) ? 'manually_edited' : 'tbd_generated',
        sourceReqId: r.id,
        isManual: false
      });
    });

    // 3. [TBD] baseline deliverable placeholders if Pages or Features are missing
    decisions.forEach(function (d) {
      if (d.status !== 'resolved' && (d.category === 'Pages' || d.category === 'Features')) {
        var baseId = 'deliv-missing-' + d.category.toLowerCase();
        var ov = overrides[baseId];
        if (ov && ov.deleted) return;
        list.push({
          id: baseId,
          text: (ov && ov.editedText) ? ov.editedText : ('[TBD] Define required ' + d.category.toLowerCase()),
          checked: Boolean(ov && ov.checked),
          isTbd: !(ov && ov.editedText),
          editStatus: (ov && ov.editedText) ? 'manually_edited' : 'tbd_generated',
          sourceReqId: null,
          isManual: false
        });
      }
    });

    // 4. Manually added deliverables
    added.forEach(function (d) {
      list.push({
        id: d.id,
        text: d.text,
        checked: Boolean(d.checked),
        isTbd: false,
        editStatus: 'manually_added',
        sourceReqId: null,
        isManual: true
      });
    });

    return list;
  }

  function buildQuestionForMissingDecision(category) {
    switch (category) {
      case 'Pages':
        return 'Which exact pages or screens must be included in the initial release?';
      case 'Features':
        return 'Which specific functional features are required for launch versus future phases?';
      case 'Content Owner':
        return 'Who will provide and approve final copy, images, branding assets, and product data?';
      case 'Deadline':
        return 'What is the target launch date or key milestone deadline?';
      case 'Definition of Done':
        return 'What are the acceptance and launch criteria (testing, browser/device support, deployment, training) for considering the project complete?';
      default:
        return 'Please clarify the missing decision for: ' + category + '.';
    }
  }

  function getEffectiveQuestions(state) {
    var qEdits = (state.manualEdits && state.manualEdits.questionEdits) || {};
    var added = (state.manualEdits && state.manualEdits.addedQuestions) || [];
    var decisions = getEffectiveMissingDecisions(state);
    var vagueList = getEffectiveVagueExpressions(state);
    var contradictions = getEffectiveContradictions(state);
    var reqs = getEffectiveRequirements(state);

    var questions = [];

    function pushQuestion(id, defaultText, sourceType, sourceLabel) {
      var edit = qEdits[id];
      if (edit && edit.deleted) return;
      questions.push({
        id: id,
        text: (edit && edit.editedText) ? edit.editedText : defaultText,
        originalText: defaultText,
        sourceType: sourceType,
        sourceLabel: sourceLabel,
        answered: Boolean(edit && edit.answered),
        answerText: edit ? (edit.answerText || '') : '',
        editStatus: (edit && edit.editedText) ? 'manually_edited' : 'auto_generated'
      });
    }

    // 1. Missing baseline decisions
    decisions.forEach(function (d) {
      if (d.status !== 'resolved') {
        pushQuestion(
          'q-decision-' + d.category.toLowerCase().replace(/\s+/g, '-'),
          buildQuestionForMissingDecision(d.category),
          'missing',
          'Missing: ' + d.category
        );
      }
    });

    // 2. Unresolved contradictions
    contradictions.forEach(function (c) {
      if (!c.resolved) {
        pushQuestion(
          'q-conflict-' + c.id,
          'We noticed potentially conflicting instructions regarding "' + c.summary + '" ("' + c.evidenceA.text + '" vs. "' + c.evidenceB.text + '"). Which direction should we follow?',
          'contradiction',
          'Contradiction'
        );
      }
    });

    // 3. Unresolved vague terms
    vagueList.forEach(function (v) {
      if (!v.resolved) {
        pushQuestion(
          'q-vague-' + v.canonicalTerm,
          'You mentioned "' + v.term + '" — could you clarify what that means in practice? (' + v.reason + ')',
          'unclear',
          'Unclear term: ' + v.canonicalTerm
        );
      }
    });

    // 4. Unresolved requires_review items
    reqs.forEach(function (r) {
      if (r.classification === 'requires_review') {
        var promptText = r.isNegated
          ? 'Please confirm this exclusion: should "' + r.text.replace(/^Exclusion \/ Do NOT include:\s*/i, '') + '" remain strictly out of scope?'
          : 'Regarding "' + r.sourceSentence + '" — should this be confirmed as a required deliverable for launch, or excluded?';
        pushQuestion(
          'q-review-' + r.id,
          promptText,
          'requires_review',
          r.isNegated ? 'Exclusion Check' : 'Requires Review'
        );
      }
    });

    // 5. Manually added questions
    added.forEach(function (q) {
      questions.push({
        id: q.id,
        text: q.text,
        originalText: q.text,
        sourceType: 'manual',
        sourceLabel: 'Manual Question',
        answered: Boolean(q.answered),
        answerText: q.answerText || '',
        editStatus: 'manually_added'
      });
    });

    return questions;
  }

  /**
   * Computes risk and completeness metrics:
   * Risk Score = min(100, 10V + 8M)
   * Levels: 0-29 Low, 30-59 Medium, 60-100 High
   * Completeness: percentage of 5 baseline categories resolved.
   */
  function computeScores(state) {
    var vagueList = getEffectiveVagueExpressions(state);
    var decisions = getEffectiveMissingDecisions(state);
    var reqs = getEffectiveRequirements(state);
    var contradictions = getEffectiveContradictions(state);

    var unresolvedVagueCount = vagueList.filter(function (v) { return !v.resolved; }).length;
    var unresolvedDecisionsCount = decisions.filter(function (d) { return d.status !== 'resolved'; }).length;
    var resolvedDecisionsCount = 5 - unresolvedDecisionsCount;

    var riskScore = Math.min(100, (10 * unresolvedVagueCount) + (8 * unresolvedDecisionsCount));
    var riskLevel = riskScore <= 29 ? 'Low' : (riskScore <= 59 ? 'Medium' : 'High');
    var completeness = Math.round((resolvedDecisionsCount / 5) * 100);

    var confirmedReqs = reqs.filter(function (r) { return r.classification === 'confirmed'; });
    var reviewReqs = reqs.filter(function (r) { return r.classification === 'requires_review'; });
    var unresolvedConflicts = contradictions.filter(function (c) { return !c.resolved; }).length;

    return {
      hasAnalyzed: Boolean(state.hasAnalyzed),
      V: unresolvedVagueCount,
      M: unresolvedDecisionsCount,
      resolvedDecisionsCount: resolvedDecisionsCount,
      riskScore: riskScore,
      riskLevel: riskLevel,
      completeness: completeness,
      confirmedCount: confirmedReqs.length,
      autoVerifiedCount: confirmedReqs.filter(function (r) { return r.isAutoVerified; }).length,
      manualOrEditedCount: confirmedReqs.filter(function (r) { return !r.isAutoVerified; }).length,
      requiresReviewCount: reviewReqs.length,
      unresolvedDecisionsCount: unresolvedDecisionsCount,
      unresolvedContradictionsCount: unresolvedConflicts
    };
  }

  function formatEditTag(req) {
    if (req.isAutoVerified) return 'Auto-Extracted (Confirmed)';
    if (req.editStatus === 'user_confirmed') return 'User-Confirmed (Originally Requires Review)';
    if (req.editStatus === 'manually_edited') return 'Manually Edited';
    if (req.editStatus === 'manually_added') return 'Manually Added';
    return 'Requires Review';
  }

  function generateMarkdownBrief(state) {
    var scores = computeScores(state);
    var reqs = getEffectiveRequirements(state);
    var vagueList = getEffectiveVagueExpressions(state);
    var decisions = getEffectiveMissingDecisions(state);
    var contradictions = getEffectiveContradictions(state);
    var deliverables = getEffectiveDeliverables(state);
    var questions = getEffectiveQuestions(state);

    var confirmed = reqs.filter(function (r) { return r.classification === 'confirmed'; });
    var review = reqs.filter(function (r) { return r.classification === 'requires_review'; });

    var lines = [];
    lines.push('# BriefReady Project Brief');
    lines.push('');
    lines.push('## Summary Metrics');
    lines.push('- **Project Completeness:** ' + scores.completeness + '% (' + scores.resolvedDecisionsCount + '/5 baseline decisions resolved)');
    lines.push('- **Scope Risk:** ' + scores.riskScore + '/100 (' + scores.riskLevel + ') [V=' + scores.V + ', M=' + scores.M + ']');
    lines.push('- **Confirmed Requirements:** ' + confirmed.length + ' (' + scores.autoVerifiedCount + ' auto-extracted, ' + scores.manualOrEditedCount + ' user-confirmed/manual)');
    lines.push('- **Unresolved Decisions:** ' + scores.M);
    lines.push('');

    lines.push('## Confirmed Requirements');
    if (confirmed.length === 0) {
      lines.push('- [TBD] No confirmed requirements yet.');
    } else {
      confirmed.forEach(function (r) {
        var evidence = r.sourceSentence ? (' | Evidence [' + r.startOffset + '..' + r.endOffset + ']: "' + r.sourceSentence + '"') : '';
        lines.push('- **[' + r.category + ']** ' + r.text + ' _(' + formatEditTag(r) + ')_' + evidence);
      });
    }
    lines.push('');

    lines.push('## Requires Review');
    if (review.length === 0) {
      lines.push('- None');
    } else {
      review.forEach(function (r) {
        lines.push('- ' + r.text + ' — ' + r.reason + ' _(Evidence [' + r.startOffset + '..' + r.endOffset + ']: "' + r.sourceSentence + '")_');
      });
    }
    lines.push('');

    lines.push('## Unclear Wording');
    if (vagueList.length === 0) {
      lines.push('- None detected');
    } else {
      vagueList.forEach(function (v) {
        var status = v.resolved ? ('Resolved: ' + (v.clarificationNote || 'Clarified')) : 'Unresolved';
        lines.push('- **"' + v.term + '"** (' + v.occurrences.length + 'x) [' + status + '] — ' + v.reason);
      });
    }
    lines.push('');

    lines.push('## Baseline Project Decisions');
    decisions.forEach(function (d) {
      lines.push('- **' + d.category + ':** ' + d.detail + (d.status === 'resolved' ? ' _(Resolved)_' : ' _(Missing)_'));
    });
    lines.push('');

    lines.push('## Contradictions');
    if (contradictions.length === 0) {
      lines.push('- None detected');
    } else {
      contradictions.forEach(function (c) {
        var status = c.resolved ? ('Resolved: ' + (c.resolutionNote || 'Resolved')) : 'Unresolved';
        lines.push('- **' + c.summary + '** [' + status + '] — "' + c.evidenceA.text + '" vs. "' + c.evidenceB.text + '"');
      });
    }
    lines.push('');

    lines.push('## Deliverables Checklist');
    if (deliverables.length === 0) {
      lines.push('- [ ] [TBD] No deliverables defined yet');
    } else {
      deliverables.forEach(function (d) {
        lines.push('- [' + (d.checked ? 'x' : ' ') + '] ' + d.text);
      });
    }
    lines.push('');

    lines.push('## Client Clarification Questions');
    if (questions.length === 0) {
      lines.push('1. No open clarification questions.');
    } else {
      questions.forEach(function (q, idx) {
        lines.push((idx + 1) + '. ' + q.text + (q.answered ? ' _(Answered: ' + (q.answerText || 'Yes') + ')_' : ''));
      });
    }

    return lines.join('\n');
  }

  function generateClientQuestionsText(state) {
    var questions = getEffectiveQuestions(state).filter(function (q) { return !q.answered; });
    if (questions.length === 0) {
      return 'No unanswered clarification questions remain.';
    }
    return questions.map(function (q, idx) {
      return (idx + 1) + '. ' + q.text;
    }).join('\n');
  }

  /**
   * Generates a polite client-facing clarification message using unanswered questions.
   * NEVER exposes internal risk calculations, V/M counts, or risk levels.
   */
  function generateClientClarificationMessage(state) {
    var reqs = getEffectiveRequirements(state).filter(function (r) {
      return r.classification === 'confirmed';
    });
    var unanswered = getEffectiveQuestions(state).filter(function (q) {
      return !q.answered;
    });

    var lines = [];
    lines.push('Hi there,');
    lines.push('');
    lines.push('Thank you for sharing your project request! We have reviewed the details so far to make sure we align on scope before starting.');
    lines.push('');

    if (reqs.length > 0) {
      lines.push('Here is what we have noted as confirmed from your message:');
      reqs.forEach(function (r) {
        lines.push('- ' + r.text);
      });
      lines.push('');
    }

    if (unanswered.length > 0) {
      lines.push('To finalize the scope, timeline, and deliverables accurately, could you please help clarify the following points?');
      lines.push('');
      unanswered.forEach(function (q, idx) {
        lines.push((idx + 1) + '. ' + q.text);
      });
      lines.push('');
      lines.push('Once we have your answers on these items, we will share the finalized project plan and next steps.');
    } else {
      lines.push('Everything looks clear and well-defined on our side! Please let us know if there is anything else you would like to add before we begin.');
    }

    lines.push('');
    lines.push('Best regards,');
    lines.push('Your Project Team');

    return lines.join('\n');
  }

  var Analyzer = {
    getEffectiveRequirements: getEffectiveRequirements,
    getDeletedExtractedRequirements: getDeletedExtractedRequirements,
    getEffectiveVagueExpressions: getEffectiveVagueExpressions,
    getEffectiveMissingDecisions: getEffectiveMissingDecisions,
    getEffectiveContradictions: getEffectiveContradictions,
    getEffectiveDeliverables: getEffectiveDeliverables,
    getEffectiveQuestions: getEffectiveQuestions,
    computeScores: computeScores,
    generateMarkdownBrief: generateMarkdownBrief,
    generateClientQuestionsText: generateClientQuestionsText,
    generateClientClarificationMessage: generateClientClarificationMessage
  };

  root.BriefReady = root.BriefReady || {};
  root.BriefReady.Analyzer = Analyzer;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Analyzer;
  }
})(typeof window !== 'undefined' ? window : globalThis);
