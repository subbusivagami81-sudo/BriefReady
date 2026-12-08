/**
 * Stage 3 Independent Unit Tests: Scoring, Classification & Exports (js/analyzer.js)
 */
(function (root) {
  'use strict';

  var Parser = root.BriefReady.Parser;
  var DataModel = root.BriefReady.DataModel;
  var Analyzer = root.BriefReady.Analyzer;
  var runner = root.BriefReadyTests.createRunner('Stage 3 - Analysis & Scoring');

  runner.test('Calculates Risk Score = min(100, 10V + 8M) using distinct vague terms and unresolved decisions', function (t) {
    var state = DataModel.createEmptyState();
    // Repeated "modern" (3x) + "professional" (1x) + "asap" (1x) => V = 3 distinct vague terms.
    // No Pages, Features, Content Owner, Deadline, Definition of Done => M = 5 unresolved decisions.
    // Risk = min(100, 10*3 + 8*5) = 70 (High), Completeness = 0%.
    DataModel.analyzeRequest(state, 'We want a modern website that feels modern, professional, and modern, built ASAP.', Parser);
    var scores = Analyzer.computeScores(state);

    t.assertEqual(scores.V, 3, 'Repeated modern must count as 1 distinct vague term (total V=3)');
    t.assertEqual(scores.M, 5, 'All 5 baseline decisions are missing');
    t.assertEqual(scores.riskScore, 70, 'Risk score must equal 10*3 + 8*5 = 70');
    t.assertEqual(scores.riskLevel, 'High', '70 must be High risk');
    t.assertEqual(scores.completeness, 0, '0/5 decisions must equal 0% completeness');
  });

  runner.test('Updates scores when manual edits resolve vague terms or missing decisions without modifying extracted evidence', function (t) {
    var state = DataModel.createEmptyState();
    DataModel.analyzeRequest(state, 'We want a modern website built ASAP.', Parser);
    var extractedBefore = JSON.stringify(state.extracted);

    // Resolve both vague terms and 3 baseline decisions manually
    DataModel.resolveVagueTerm(state, 'modern', 'Minimalist white + navy layout');
    DataModel.resolveVagueTerm(state, 'asap', 'Target launch July 1');
    DataModel.resolveMissingDecision(state, 'Pages', 'Home, About, Contact');
    DataModel.resolveMissingDecision(state, 'Features', 'Contact form');
    DataModel.resolveMissingDecision(state, 'Deadline', 'July 1, 2026');

    var scores = Analyzer.computeScores(state);
    t.assertEqual(scores.V, 0, 'Both vague terms resolved');
    t.assertEqual(scores.M, 2, '2 baseline decisions remain missing');
    t.assertEqual(scores.riskScore, 16, 'Risk score should update to 10*0 + 8*2 = 16');
    t.assertEqual(scores.riskLevel, 'Low', '16 must be Low risk');
    t.assertEqual(scores.completeness, 60, '3/5 resolved decisions = 60% completeness');
    t.assertEqual(JSON.stringify(state.extracted), extractedBefore, 'Scoring and manual resolutions must NOT modify extracted evidence');
  });

  runner.test('Never labels manually added, edited, or user-confirmed requirements as automatically verified', function (t) {
    var state = DataModel.createEmptyState();
    DataModel.analyzeRequest(state, 'We need a Contact page. Maybe add a blog later.', Parser);

    var autoConfirmed = state.extracted.requirements.filter(function (r) { return r.classification === 'confirmed'; })[0];
    var reviewItem = state.extracted.requirements.filter(function (r) { return r.classification === 'requires_review'; })[0];

    DataModel.editExtractedRequirement(state, autoConfirmed.id, 'Contact page with office map', 'Page');
    DataModel.confirmReviewRequirement(state, reviewItem.id);
    DataModel.editExtractedRequirement(state, reviewItem.id, 'Optional blog for Phase 2', 'Page');
    DataModel.addManualRequirement(state, 'Custom CRM webhook', 'Integration');

    var effective = Analyzer.getEffectiveRequirements(state);
    t.assertEqual(effective.length, 3);
    effective.forEach(function (req) {
      t.assertEqual(req.isAutoVerified, false, 'Edited, user-confirmed, and manual items must NEVER have isAutoVerified=true');
      t.assertEqual(req.classification, 'confirmed', 'Editing a user-confirmed item must keep it confirmed');
    });
  });

  runner.test('Caps Risk Score at 100 when 10V + 8M exceeds 100 and classifies Medium boundary accurately', function (t) {
    var state = DataModel.createEmptyState();
    // 7 distinct vague terms + 5 missing decisions = 70 + 40 = 110 -> capped at 100
    DataModel.analyzeRequest(state, 'Build a modern, professional, simple, easy, clean, sleek, affordable site.', Parser);
    var highScores = Analyzer.computeScores(state);
    t.assertEqual(highScores.riskScore, 100, 'Risk score must cap at 100');

    var medState = DataModel.createEmptyState();
    // 0 vague terms + 4 missing decisions (Pages resolved) = 32 -> Medium (30-59)
    DataModel.analyzeRequest(medState, 'We need a Home page.', Parser);
    var medScores = Analyzer.computeScores(medState);
    t.assertEqual(medScores.V, 0);
    t.assertEqual(medScores.M, 4);
    t.assertEqual(medScores.riskScore, 32);
    t.assertEqual(medScores.riskLevel, 'Medium');
    t.assertEqual(medScores.completeness, 20);
  });

  runner.test('Generates deliverables with [TBD] markers and hides internal risk from Client View message', function (t) {
    var state = DataModel.createEmptyState();
    DataModel.analyzeRequest(state, 'We need a modern Home page. Maybe add a blog later.', Parser);

    var deliverables = Analyzer.getEffectiveDeliverables(state);
    var hasConfirmedHome = deliverables.some(function (d) { return !d.isTbd && d.text.indexOf('Home') !== -1; });
    var hasTbdItem = deliverables.some(function (d) { return d.isTbd && d.text.indexOf('[TBD]') !== -1; });
    t.assert(hasConfirmedHome, 'Deliverables should include confirmed Home page');
    t.assert(hasTbdItem, 'Deliverables should include [TBD] for uncertain/missing items');

    var clientMsg = Analyzer.generateClientClarificationMessage(state);
    t.assert(clientMsg.indexOf('Risk Score') === -1, 'Client message must not expose Risk Score');
    t.assert(clientMsg.indexOf('10V') === -1, 'Client message must not expose internal formula');
    t.assert(clientMsg.indexOf('High') === -1 && clientMsg.indexOf('Medium') === -1, 'Client message must not expose risk levels');
    t.assert(clientMsg.indexOf('1.') !== -1, 'Client message must contain numbered clarification questions');
  });

  root.Stage3Summary = runner.renderToDOM('test-output');
})(typeof window !== 'undefined' ? window : globalThis);
