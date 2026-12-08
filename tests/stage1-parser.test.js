/**
 * Stage 1 Independent Unit Tests: Parsing Engine (js/parser.js)
 */
(function (root) {
  'use strict';

  var Parser = root.BriefReady.Parser;
  var runner = root.BriefReadyTests.createRunner('Stage 1 - Parsing Engine');

  runner.test('Extracts explicit confirmed requirements with exact source sentences and offsets', function (t) {
    var input = 'We need a Home page, About page, Contact page, and a contact form. The site must be mobile-responsive.';
    var res = Parser.parseRequest(input);

    var confirmed = res.requirements.filter(function (r) { return r.classification === 'confirmed'; });
    var labels = confirmed.map(function (r) { return r.text; });

    t.assert(labels.indexOf('Home / Landing page') !== -1, 'Should extract Home / Landing page');
    t.assert(labels.indexOf('About page') !== -1, 'Should extract About page');
    t.assert(labels.indexOf('Contact page') !== -1, 'Should extract Contact page');
    t.assert(labels.indexOf('Contact / Inquiry form') !== -1, 'Should extract Contact / Inquiry form');
    t.assert(labels.indexOf('Mobile-responsive layout') !== -1, 'Should extract Mobile-responsive layout');

    confirmed.forEach(function (req) {
      t.assertEqual(input.slice(req.startOffset, req.endOffset), req.sourceSentence, 'Offsets must slice exact sentence');
    });
  });

  runner.test('Detects vague expressions with exact offsets and groups repeated terms distinctly', function (t) {
    var input = 'We want a modern website that looks modern and professional. Please make it modern and finish ASAP.';
    var res = Parser.parseRequest(input);

    var canonicals = res.vagueExpressions.map(function (v) { return v.canonicalTerm; });
    t.assertEqual(canonicals.length, 3, 'Should detect 3 distinct vague terms (modern, professional, asap)');

    var modernGroup = res.vagueExpressions.filter(function (v) { return v.canonicalTerm === 'modern'; })[0];
    t.assert(!!modernGroup, 'Modern group should exist');
    t.assertEqual(modernGroup.occurrences.length, 3, 'Modern appeared 3 times');

    res.vagueExpressions.forEach(function (v) {
      t.assert(v.reason && v.reason.length > 10, 'Each vague expression must explain why clarification is needed');
      v.occurrences.forEach(function (occ) {
        t.assertEqual(input.slice(occ.startOffset, occ.endOffset), occ.text, 'Vague occurrence offsets must match exact text');
        t.assertEqual(input.slice(occ.sentenceStartOffset, occ.sentenceEndOffset), occ.sentenceText, 'Vague sentence offsets must match exact sentence');
      });
    });
  });

  runner.test('Checks all 5 missing baseline categories and does NOT treat ASAP as a valid Deadline', function (t) {
    var input = 'We need a modern website finished ASAP.';
    var res = Parser.parseRequest(input);

    t.assertEqual(res.missingDecisions.length, 5, 'Should return all 5 baseline categories');
    res.missingDecisions.forEach(function (d) {
      t.assertEqual(d.status, 'missing', d.category + ' should be missing when unstated or vague');
      t.assert(d.detail.indexOf('[TBD]') !== -1, 'Missing decision detail must include [TBD]');
    });
  });

  runner.test('Detects resolved baseline categories when explicitly stated', function (t) {
    var input = [
      'We need a Home page and Contact page with a contact form.',
      'Our team will provide all copy and photos.',
      'Launch deadline is June 15, 2026.',
      'Definition of done: deployed to our domain and passes mobile QA testing.'
    ].join(' ');
    var res = Parser.parseRequest(input);

    res.missingDecisions.forEach(function (d) {
      t.assertEqual(d.status, 'resolved', d.category + ' should be resolved');
      t.assertEqual(input.slice(d.startOffset, d.endOffset), d.evidenceText, 'Baseline evidence offsets must match exact slice');
    });
  });

  runner.test('Never interprets negative statements as confirmed positive requirements', function (t) {
    var input = 'We need a Contact page and contact form. Do not include a blog or user login. No payment gateway needed.';
    var res = Parser.parseRequest(input);

    var confirmedLabels = res.requirements
      .filter(function (r) { return r.classification === 'confirmed'; })
      .map(function (r) { return r.text; });

    t.assert(confirmedLabels.indexOf('Contact page') !== -1, 'Contact page should be confirmed');
    t.assert(confirmedLabels.indexOf('Blog / News section') === -1, 'Negated blog must NOT be confirmed');
    t.assert(confirmedLabels.indexOf('User authentication & accounts') === -1, 'Negated user login must NOT be confirmed');
    t.assert(confirmedLabels.indexOf('Payment processing') === -1, 'Negated payment gateway must NOT be confirmed');

    var negatedReviews = res.requirements.filter(function (r) {
      return r.classification === 'requires_review' && r.isNegated;
    });
    t.assert(negatedReviews.length >= 3, 'Negated clauses should be captured as requires_review exclusions');
  });

  runner.test('Detects contradictory requirements and preserves both sides of evidence', function (t) {
    var input = 'Customers must have user login to view orders. Actually, no user login is required. Keep it a static site with no backend, and include online checkout with Stripe. We need this ASAP, though there is no rush on our end.';
    var res = Parser.parseRequest(input);

    t.assert(res.contradictions.length >= 3, 'Should detect polarity, static-vs-dynamic, and timeline contradictions');
    res.contradictions.forEach(function (c) {
      t.assertEqual(input.slice(c.evidenceA.startOffset, c.evidenceA.endOffset), c.evidenceA.text, 'Evidence A offsets must match exact sentence');
      t.assertEqual(input.slice(c.evidenceB.startOffset, c.evidenceB.endOffset), c.evidenceB.text, 'Evidence B offsets must match exact sentence');
    });
  });

  runner.test('Routes uncertain, hedged, and ambiguous statements to requires_review instead of confirmed', function (t) {
    var input = 'Maybe add a blog later if possible. We also want to integrate with our system and handle onboarding. Ideally include dark mode as a nice to have.';
    var res = Parser.parseRequest(input);

    var confirmed = res.requirements.filter(function (r) { return r.classification === 'confirmed'; });
    var review = res.requirements.filter(function (r) { return r.classification === 'requires_review'; });

    t.assertEqual(confirmed.length, 0, 'Uncertain/ambiguous statements must not become confirmed');
    t.assert(review.length >= 3, 'Hedged and ambiguous statements must appear in requires_review');
  });

  runner.test('Handles long multi-paragraph requests with abbreviations, decimals, and bullets accurately', function (t) {
    var input = [
      'Project Overview: We are launching v2.0 of our B2B portal (e.g. client resources, etc.) within 8 weeks.',
      '- Homepage with clear value proposition',
      '- Pricing page with 3 tiers ($19.99, $49.99, Enterprise)',
      '- Search functionality and CSV export for reports',
      '- Google Analytics integration',
      '',
      'Our marketing team will supply all text and product photos.',
      'Project is complete when deployed to production and passes WCAG 2.1 AA checks.'
    ].join('\n');

    var res = Parser.parseRequest(input);
    var confirmed = res.requirements.filter(function (r) { return r.classification === 'confirmed'; });
    t.assert(confirmed.length >= 5, 'Should extract multiple confirmed items across bullets');

    // Verify no false split inside v2.0 or $19.99 or e.g.
    var hasBrokenDecimal = res.sentences.some(function (s) {
      return s.text === '0 of our B2B portal' || /^\d{2}\)/.test(s.text);
    });
    t.assert(!hasBrokenDecimal, 'Decimals and abbreviations should not break sentence segmentation');

    res.sentences.forEach(function (s) {
      t.assertEqual(input.slice(s.startOffset, s.endOffset), s.text, 'Sentence offsets must stay exact on long multiline input');
    });
    res.requirements.forEach(function (r) {
      t.assertEqual(input.slice(r.startOffset, r.endOffset), r.sourceSentence, 'Requirement offsets must stay exact on long multiline input');
    });
  });

  runner.test('Handles empty or whitespace-only input safely', function (t) {
    var res = Parser.parseRequest('   \n  ');
    t.assertEqual(res.requirements.length, 0, 'No requirements extracted');
    t.assertEqual(res.vagueExpressions.length, 0, 'No vague expressions extracted');
    t.assertEqual(res.missingDecisions.length, 5, 'All 5 baseline categories flagged missing');
  });

  runner.test('Rejects comma-separated vague adjective phrases and handles long negated lists & location qualifiers', function (t) {
    var vagueText = 'Hi team, we need a modern, professional website finished ASAP.';
    var vagueRes = Parser.parseRequest(vagueText);
    var vagueConfirmed = vagueRes.requirements.filter(function (r) { return r.classification === 'confirmed'; });
    t.assertEqual(vagueConfirmed.length, 0, 'Comma-separated vague website phrase must yield 0 confirmed items');

    var negListText = 'Do not include a blog, newsletter signup, live chat, and customer reviews.';
    var negListRes = Parser.parseRequest(negListText);
    var negConfirmed = negListRes.requirements.filter(function (r) { return r.classification === 'confirmed'; });
    t.assertEqual(negConfirmed.length, 0, 'All items in a negated list must stay out of confirmed');

    var authConflictText = 'Users must have user authentication & accounts, though we want to keep it simple with no user login on the main dashboard.';
    var authRes = Parser.parseRequest(authConflictText);
    var authConflicts = authRes.contradictions.map(function (c) { return c.summary; });
    t.assert(authConflicts.indexOf('Conflicting requirement for "User authentication & accounts"') !== -1, 'Should detect auth conflict across though-clause');
    var excludedDash = authRes.requirements.some(function (r) { return r.isNegated && r.topic === 'dashboard_screen'; });
    t.assert(!excludedDash, 'Location phrase "on the main dashboard" must not be misclassified as negated');
  });

  root.Stage1Summary = runner.renderToDOM('test-output');
})(typeof window !== 'undefined' ? window : globalThis);
