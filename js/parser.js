/**
 * BriefReady - Stage 1: Deterministic Rule-Based Parsing Engine
 *
 * Converts raw client requests into structured, evidence-backed extractions
 * without external APIs or nondeterministic guessing.
 *
 * Core guarantees:
 * - Every extracted item retains its original source sentence and exact
 *   character startOffset / endOffset into the original request string.
 * - Negated statements are never promoted to positive confirmed requirements.
 * - Uncertain / low-confidence statements are routed to requiresReview.
 * - Missing baseline decisions are explicitly flagged rather than assumed.
 */
(function (root) {
  'use strict';

  var BASELINE_CATEGORIES = [
    'Pages',
    'Features',
    'Content Owner',
    'Deadline',
    'Definition of Done'
  ];

  // Abbreviations that should not trigger sentence splitting on their trailing period.
  var ABBREVIATIONS = /\b(?:e\.g|i\.e|etc|vs|dr|mr|mrs|ms|prof|inc|ltd|corp|est|approx|v\d+)\.$/i;

  var VAGUE_TERMS = [
    {
      canonical: 'modern',
      pattern: /\bmodern(?:ize|ized|izing)?\b/gi,
      reason: 'Subjective aesthetic term — clarify preferred visual references, layout style, typography, and brand guidelines.'
    },
    {
      canonical: 'professional',
      pattern: /\bprofessional(?:ly)?\b/gi,
      reason: 'Subjective tone and visual expectation — clarify industry benchmark examples and desired brand voice.'
    },
    {
      canonical: 'easy',
      pattern: /\beas(?:y|ily)\b/gi,
      reason: 'Lacks measurable usability criteria — clarify specific workflows, admin editing expectations, or task steps.'
    },
    {
      canonical: 'simple',
      pattern: /\bsimpl(?:e|y|ify)\b/gi,
      reason: 'Ambiguous scope descriptor — clarify exact page count, feature boundaries, or layout minimalism.'
    },
    {
      canonical: 'quickly',
      pattern: /\bquick(?:ly)?\b/gi,
      reason: 'Unquantified speed or schedule term — clarify whether this means page load performance or a target launch date.'
    },
    {
      canonical: 'asap',
      pattern: /\basap\b/gi,
      reason: 'Undefined urgency — clarify a specific calendar deadline or milestone date.'
    },
    {
      canonical: 'soon',
      pattern: /\bsoon\b/gi,
      reason: 'Undefined timeframe — clarify a concrete target launch date or week.'
    },
    {
      canonical: 'affordable',
      pattern: /\b(?:affordable|cheap|budget-friendly|inexpensive)\b/gi,
      reason: 'Undefined budget constraint — clarify target budget range and MVP feature priorities.'
    },
    {
      canonical: 'user-friendly',
      pattern: /\buser[\s-]+friendly\b/gi,
      reason: 'Subjective UX expectation — clarify target personas, accessibility requirements, and key user journeys.'
    },
    {
      canonical: 'clean',
      pattern: /\bclean(?:er)?\b/gi,
      reason: 'Subjective visual preference — clarify layout density, whitespace, and design references.'
    },
    {
      canonical: 'sleek',
      pattern: /\bsleek\b/gi,
      reason: 'Subjective visual descriptor — clarify visual examples and UI style expectations.'
    },
    {
      canonical: 'intuitive',
      pattern: /\bintuitive(?:ly)?\b/gi,
      reason: 'Subjective usability term — clarify navigation hierarchy, onboarding expectations, and user flows.'
    },
    {
      canonical: 'fast',
      pattern: /\bfast(?:er)?\b/gi,
      reason: 'Unquantified performance or timeline target — specify load time thresholds (e.g., <2s) or delivery dates.'
    },
    {
      canonical: 'seamless',
      pattern: /\bseamless(?:ly)?\b/gi,
      reason: 'Undefined integration or UX quality — clarify exact system sync, authentication, or transition behavior.'
    },
    {
      canonical: 'nice',
      pattern: /\b(?:nice|nice-looking)\b/gi,
      reason: 'Subjective quality term — clarify concrete design references or acceptance criteria.'
    },
    {
      canonical: 'flexible',
      pattern: /\bflexible\b/gi,
      reason: 'Ambiguous requirement — clarify which settings, layouts, or dates need flexibility.'
    },
    {
      canonical: 'robust',
      pattern: /\brobust\b/gi,
      reason: 'Unmeasured engineering claim — clarify expected traffic, uptime, error handling, or validation rules.'
    },
    {
      canonical: 'scalable',
      pattern: /\bscalable\b/gi,
      reason: 'Unquantified growth requirement — clarify expected user volume, catalog size, or concurrency.'
    },
    {
      canonical: 'high quality',
      pattern: /\bhigh[\s-]+quality\b/gi,
      reason: 'Subjective quality expectation — define measurable testing, design, or performance standards.'
    },
    {
      canonical: 'cutting-edge',
      pattern: /\bcutting[\s-]+edge\b/gi,
      reason: 'Subjective buzzword — clarify specific technologies, interactions, or visual expectations.'
    },
    {
      canonical: 'engaging',
      pattern: /\bengaging\b/gi,
      reason: 'Subjective UX goal — clarify desired interactive elements, media, or conversion metrics.'
    },
    {
      canonical: 'streamlined',
      pattern: /\bstreamlined\b/gi,
      reason: 'Ambiguous workflow improvement — specify which steps should be removed or automated.'
    },
    {
      canonical: 'etc.',
      pattern: /\b(?:etc\.?|and\s+more|and\s+so\s+on)\b/gi,
      reason: 'Open-ended scope placeholder — enumerate all required items explicitly to prevent scope creep.'
    },
    {
      canonical: 'various',
      pattern: /\b(?:various|several|a\s+few|some\s+(?:other|extra|additional))\b/gi,
      reason: 'Unquantified scope count — specify the exact number and names of items required.'
    },
    {
      canonical: 'something like',
      pattern: /\b(?:something\s+like|similar\s+to)\b/gi,
      reason: 'Indirect reference — specify which exact features or behaviors from the reference are required.'
    }
  ];

  // Negation cues that invert or exclude a requirement in a clause.
  // Carefully avoids "no later than" (a deadline phrase) and "no hidden fees".
  var NEGATION_PATTERN = /\b(?:(?:do\s+not|don't|does\s+not|doesn't|did\s+not|didn't|will\s+not|won't|would\s+not|wouldn't|should\s+not|shouldn't|cannot|can't|must\s+not|mustn't|never|without|exclude|excluding|skip|avoid|not\s+needed|not\s+required|not\s+necessary|not\s+want)\b|no\b\s+(?!later\b|more\s+than\b|less\b|hidden\b))/i;

  // Uncertainty / hedging cues that lower confidence and force Requires Review.
  var HEDGE_PATTERN = /\b(?:maybe|might|possibly|probably|perhaps|ideally|nice\s+to\s+have|would\s+be\s+nice|if\s+possible|could\s+(?:have|add|include|also)|potentially|not\s+sure|unsure|thinking\s+about|considering|eventually|later\s+phase|future\s+phase|phase\s*2|optional(?:ly)?|or\s+something|kind\s+of|sort\s+of|open\s+to|depending\s+on|if\s+budget\s+allows|if\s+time\s+permits|tbd|to\s+be\s+decided|to\s+be\s+determined|let's\s+see|we'll\s+see)\b/i;

  // Explicit requirement intent verbs/markers.
  var REQUIREMENT_CUE_PATTERN = /\b(?:need(?:s|ed)?|require(?:s|d)?|must\s+(?:have|include|support|allow|provide|be)|should\s+(?:have|include|support|allow|provide)|want(?:s|ed)?(?:\s+to\s+(?:have|add|include|build|create|redesign))?|looking\s+(?:for|to\s+(?:build|create|add|redesign))|include(?:s|d)?|build|create|develop|redesign|implement|add|integrate|support|features?|pages?|screens?|views?|deliverables?)\b/i;

  // Concrete domain requirement catalog.
  var REQUIREMENT_CATALOG = [
    // Pages / Screens
    { label: 'Home / Landing page', topic: 'home_page', category: 'Page', pattern: /\b(?:home\s*page|homepage|landing\s*page|main\s*page)\b/i },
    { label: 'About page', topic: 'about_page', category: 'Page', pattern: /\babout(?:\s+us)?\s+page\b/i },
    { label: 'Contact page', topic: 'contact_page', category: 'Page', pattern: /\bcontact(?:\s+us)?\s+page\b/i },
    { label: 'Services page', topic: 'services_page', category: 'Page', pattern: /\bservices?\s+page\b/i },
    { label: 'Pricing page', topic: 'pricing_page', category: 'Page', pattern: /\bpricing\s+page\b/i },
    { label: 'FAQ page', topic: 'faq_page', category: 'Page', pattern: /\bfaq\s+page\b|\bfrequently\s+asked\s+questions\b/i },
    { label: 'Portfolio / Gallery page', topic: 'portfolio_page', category: 'Page', pattern: /\b(?:portfolio|case\s+studies|gallery)\s+page\b/i },
    { label: 'Blog / News section', topic: 'blog', category: 'Page', pattern: /\b(?:blog(?:\s+page|\s+section)?|news\s+(?:page|section)|articles\s+section)\b/i },
    { label: 'Product catalog / Listing page', topic: 'catalog', category: 'Page', pattern: /\b(?:product\s+(?:catalog|listing|directory|list)\s*(?:page)?|shop\s+page|storefront\s+page|product\s+pages?)\b/i },
    { label: 'Product detail page', topic: 'product_detail', category: 'Page', pattern: /\bproduct\s+detail(?:s)?\s+(?:page|view|screen)s?\b/i },
    { label: 'Shopping cart page', topic: 'cart_page', category: 'Page', pattern: /\b(?:shopping\s+cart|cart)\s+(?:page|screen|drawer)\b/i },
    { label: 'Checkout page', topic: 'checkout_page', category: 'Page', pattern: /\bcheckout\s+(?:page|screen|flow)\b/i },
    { label: 'Login / Signup screen', topic: 'auth_screen', category: 'Page', pattern: /\b(?:login|sign[\s-]?in|sign[\s-]?up|registration)\s+(?:page|screen|view)s?\b/i },
    { label: 'User profile / Account screen', topic: 'profile_screen', category: 'Page', pattern: /\b(?:user\s+profile|account|settings)\s+(?:page|screen|view)s?\b/i },
    { label: 'Dashboard screen', topic: 'dashboard_screen', category: 'Page', pattern: /\b(?:analytics\s+|admin\s+|user\s+)?dashboard(?:\s+(?:page|screen|view))?\b/i },
    { label: 'Onboarding flow / screens', topic: 'onboarding', category: 'Page', pattern: /\bonboarding\s+(?:flow|screens?|pages?|experience)\b/i },

    // Features
    { label: 'Contact / Inquiry form', topic: 'contact_form', category: 'Feature', pattern: /\b(?:contact|inquiry|lead|feedback)\s+form\b/i },
    { label: 'Shopping cart functionality', topic: 'cart', category: 'Feature', pattern: /\bshopping\s+cart\b|\badd\s+to\s+cart\b|\bcart\s+functionality\b/i },
    { label: 'Online checkout', topic: 'checkout', category: 'Feature', pattern: /\b(?:online\s+)?checkout\b/i },
    { label: 'Payment processing', topic: 'payments', category: 'Feature', pattern: /\b(?:payment\s+(?:gateway|processing|integration)|stripe|paypal|credit\s+card\s+payments?|online\s+payments?)\b/i },
    { label: 'User authentication & accounts', topic: 'auth', category: 'Feature', pattern: /\b(?:user\s+(?:authentication|accounts?|login|registration)|account\s+creation|sign[\s-]?in|sign[\s-]?up|oauth|sso|member(?:ship)?\s+(?:login|accounts?|portal)|user\s+login)\b/i },
    { label: 'Search functionality', topic: 'search', category: 'Feature', pattern: /\b(?:site\s+search|product\s+search|search\s+(?:bar|feature|functionality|filter)|search\s+and\s+filter)\b/i },
    { label: 'Category & attribute filtering', topic: 'filtering', category: 'Feature', pattern: /\b(?:category\s+filter(?:s|ing)?|product\s+filter(?:s|ing)?|filtering\s+and\s+sorting|filter\s+by)\b/i },
    { label: 'Admin panel / CMS', topic: 'admin_cms', category: 'Feature', pattern: /\b(?:admin\s+(?:panel|portal|interface)|cms|content\s+management(?:\s+system)?|wordpress|webflow|shopify)\b/i },
    { label: 'Inventory & stock management', topic: 'inventory', category: 'Feature', pattern: /\b(?:inventory\s+(?:management|tracking)|stock\s+(?:management|tracking|levels?))\b/i },
    { label: 'Order tracking & management', topic: 'order_tracking', category: 'Feature', pattern: /\b(?:order\s+(?:tracking|management|history|notifications?))\b/i },
    { label: 'Booking / Appointment scheduling', topic: 'booking', category: 'Feature', pattern: /\b(?:booking\s+(?:system|calendar|form)|appointment\s+scheduling|calendar\s+integration)\b/i },
    { label: 'Email / Push notifications', topic: 'notifications', category: 'Feature', pattern: /\b(?:email\s+notifications?|push\s+notifications?|automated\s+emails?|sms\s+alerts?)\b/i },
    { label: 'Newsletter signup', topic: 'newsletter', category: 'Feature', pattern: /\b(?:newsletter\s+(?:signup|sign-up|form|subscription)|email\s+subscription)\b/i },
    { label: 'Customer reviews & ratings', topic: 'reviews', category: 'Feature', pattern: /\b(?:customer\s+reviews?|product\s+reviews?|ratings?\s+and\s+reviews?)\b/i },
    { label: 'Wishlist / Saved items', topic: 'wishlist', category: 'Feature', pattern: /\b(?:wishlist|saved\s+items|favorites)\b/i },
    { label: 'File / Media upload', topic: 'file_upload', category: 'Feature', pattern: /\b(?:file\s+upload|image\s+upload|document\s+upload)\b/i },
    { label: 'Live chat / Support widget', topic: 'live_chat', category: 'Feature', pattern: /\b(?:live\s+chat|chat\s+widget|real[\s-]?time\s+chat|support\s+chat)\b/i },
    { label: 'Data export (CSV/PDF)', topic: 'export', category: 'Feature', pattern: /\b(?:csv\s+export|pdf\s+export|export\s+(?:to\s+)?(?:csv|pdf|excel)|downloadable\s+reports?)\b/i },
    { label: 'Analytics & reporting', topic: 'analytics', category: 'Feature', pattern: /\b(?:google\s+analytics|analytics\s+(?:tracking|reporting|integration)|conversion\s+tracking)\b/i },
    { label: 'Multi-language / Localization', topic: 'i18n', category: 'Feature', pattern: /\b(?:multi[\s-]?language|multilingual|localization|bilingual)\b/i },
    { label: 'Dark mode / Theme toggle', topic: 'dark_mode', category: 'Feature', pattern: /\b(?:dark\s+mode|theme\s+(?:toggle|switcher))\b/i },
    { label: 'Social media links / integration', topic: 'social', category: 'Feature', pattern: /\bsocial\s+media\s+(?:links?|integration|sharing)\b/i },
    { label: 'Map / Location integration', topic: 'map', category: 'Feature', pattern: /\b(?:google\s+maps?|interactive\s+map|store\s+locator)\b/i },
    { label: 'API / CRM integration', topic: 'api_integration', category: 'Integration', pattern: /\b(?:api\s+integration|crm\s+integration|webhook(?:s)?|rest\s+api|salesforce|hubspot|mailchimp)\b/i },

    // Technical / Design explicit specs
    { label: 'Mobile-responsive layout', topic: 'responsive', category: 'Technical', pattern: /\b(?:mobile[\s-]+responsive|responsive\s+(?:design|layout)|work\s+on\s+(?:mobile|desktop\s+and\s+mobile)|mobile\s+and\s+desktop)\b/i },
    { label: 'Accessibility compliance (WCAG)', topic: 'accessibility', category: 'Technical', pattern: /\b(?:wcag(?:\s+2\.[012])?(?:\s+aa)?|accessibility\s+compliance|screen\s+reader\s+support|keyboard\s+navigation)\b/i },
    { label: 'SEO setup & metadata', topic: 'seo', category: 'Technical', pattern: /\b(?:seo\s+(?:optimization|setup|metadata)|meta\s+tags|xml\s+sitemap)\b/i },
    { label: 'SSL / HTTPS security', topic: 'ssl', category: 'Technical', pattern: /\b(?:ssl\s+certificate|https|gdpr\s+compliance)\b/i }
  ];

  // Baseline decision detection patterns (excluding vague terms like ASAP/soon).
  var CONTENT_OWNER_PATTERN = /\b(?:(?:we|our\s+team|client|i|marketing\s+team)\s+will\s+(?:provide|supply|send|write|prepare|deliver)\s+(?:all\s+)?(?:the\s+)?(?:copy|text|content|images|photos|photography|assets|product\s+(?:data|descriptions?|photos?)|branding)|(?:you|your\s+team|agency|developer|designer)\s+(?:will\s+|need\s+to\s+|should\s+)?(?:write|create|source|provide)\s+(?:all\s+)?(?:the\s+)?(?:copy|text|content|images|photos)|content\s+(?:will\s+be\s+)?(?:provided|supplied|owned)\s+by\s+[a-z\s]+|copywriting\s+(?:is\s+)?(?:included|handled\s+by\s+[a-z\s]+))\b/i;

  var DEADLINE_PATTERN = /\b(?:(?:by|before|deadline(?:\s+is)?|target(?:\s+launch)?(?:\s+date)?(?:\s+is)?|launch(?:\s+on|\s+by)?|due(?:\s+on|\s+by)?|no\s+later\s+than)\s+(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|(?:within|in)\s+\d+\s+(?:days?|weeks?|months?)|(?:by|in)\s+q[1-4](?:\s+\d{4})?|(?:by|before)\s+(?:end\s+of\s+)?(?:this|next)\s+(?:week|month|friday|monday))\b/i;

  var DEFINITION_OF_DONE_PATTERN = /\b(?:definition\s+of\s+done|acceptance\s+criteria|launch\s+criteria|success\s+criteria|considered\s+(?:done|complete)\s+when|project\s+is\s+complete\s+when|ready\s+when|deployed\s+to\s+(?:production|our\s+domain|live\s+server)|live\s+on\s+our\s+domain|handover\s+(?:with|and)\s+training|lighthouse\s+score\s+(?:of\s+)?\d+|passes\s+(?:qa|user\s+acceptance|uat|wcag))\b/i;

  function makeId(prefix, index) {
    return prefix + '-' + (index + 1);
  }

  /**
   * Segments raw text into sentences/list items while preserving exact
   * character offsets inside `originalText`.
   */
  function segmentSentences(originalText) {
    if (typeof originalText !== 'string' || originalText.length === 0) {
      return [];
    }

    var spans = [];
    var len = originalText.length;
    var start = 0;
    var i = 0;

    function pushSpan(rawStart, rawEnd) {
      var s = rawStart;
      var e = rawEnd;
      while (s < e && /\s/.test(originalText.charAt(s))) {
        s++;
      }
      while (e > s && /\s/.test(originalText.charAt(e - 1))) {
        e--;
      }
      if (e > s) {
        spans.push({
          id: makeId('sent', spans.length),
          text: originalText.slice(s, e),
          startOffset: s,
          endOffset: e
        });
      }
    }

    while (i < len) {
      var ch = originalText.charAt(i);

      // Line break separates bullets/lines cleanly.
      if (ch === '\n' || ch === '\r') {
        pushSpan(start, i);
        if (ch === '\r' && originalText.charAt(i + 1) === '\n') {
          i++;
        }
        i++;
        start = i;
        continue;
      }

      // Sentence-ending punctuation (. ! ?)
      if (ch === '.' || ch === '!' || ch === '?') {
        var next = i + 1 < len ? originalText.charAt(i + 1) : '';
        var prev = i > 0 ? originalText.charAt(i - 1) : '';
        var isDecimal = ch === '.' && /\d/.test(prev) && /\d/.test(next);
        var sliceUpToDot = originalText.slice(start, i + 1);
        var isAbbrev = ch === '.' && ABBREVIATIONS.test(sliceUpToDot);
        var isEllipsis = ch === '.' && next === '.';

        if (!isDecimal && !isAbbrev && !isEllipsis && (next === '' || /\s/.test(next))) {
          pushSpan(start, i + 1);
          i++;
          start = i;
          continue;
        }
      }

      i++;
    }

    if (start < len) {
      pushSpan(start, len);
    }

    return spans;
  }

  /**
   * Splits a sentence into logical clauses so mixed positive/negative clauses
   * (e.g., "We need a contact form, but no login") are evaluated accurately,
   * while retaining the parent sentence offsets as evidence.
   */
  function splitClauses(sentence) {
    var text = sentence.text;
    var splitRegex = /(?:\s*;\s*|\s*,\s+(?=(?:but|however|though|although|whereas|yet|and\s+(?:no|don't|do\s+not|without|never|avoid|maybe|if\s+possible))\b)|\s+\b(?:but|however|though|although|whereas)\b\s+)/gi;
    var clauses = [];
    var lastIdx = 0;
    var match;

    while ((match = splitRegex.exec(text)) !== null) {
      var part = text.slice(lastIdx, match.index);
      var trimmed = part.trim();
      if (trimmed.length > 0) {
        var lead = part.indexOf(trimmed);
        clauses.push({
          text: trimmed,
          startOffset: sentence.startOffset + lastIdx + lead,
          endOffset: sentence.startOffset + lastIdx + lead + trimmed.length
        });
      }
      lastIdx = match.index + match[0].length;
    }

    var tail = text.slice(lastIdx);
    var trimmedTail = tail.trim();
    if (trimmedTail.length > 0) {
      var tailLead = tail.indexOf(trimmedTail);
      clauses.push({
        text: trimmedTail,
        startOffset: sentence.startOffset + lastIdx + tailLead,
        endOffset: sentence.startOffset + lastIdx + tailLead + trimmedTail.length
      });
    }

    return clauses.length > 0 ? clauses : [{
      text: sentence.text,
      startOffset: sentence.startOffset,
      endOffset: sentence.endOffset
    }];
  }

  /**
   * Extracts vague expressions with exact character offsets and distinct grouping.
   */
  function extractVagueExpressions(originalText, sentences) {
    var groupsByCanonical = {};
    var order = [];

    function findSentenceForOffset(offset) {
      for (var i = 0; i < sentences.length; i++) {
        if (offset >= sentences[i].startOffset && offset <= sentences[i].endOffset) {
          return sentences[i];
        }
      }
      return null;
    }

    for (var t = 0; t < VAGUE_TERMS.length; t++) {
      var entry = VAGUE_TERMS[t];
      var regex = new RegExp(entry.pattern.source, entry.pattern.flags);
      var match;

      while ((match = regex.exec(originalText)) !== null) {
        var matchedText = match[0];
        var startOffset = match.index;
        var endOffset = startOffset + matchedText.length;
        var sent = findSentenceForOffset(startOffset);

        if (!groupsByCanonical[entry.canonical]) {
          groupsByCanonical[entry.canonical] = {
            id: makeId('vague', order.length),
            canonicalTerm: entry.canonical,
            term: matchedText,
            reason: entry.reason,
            occurrences: []
          };
          order.push(entry.canonical);
        }

        groupsByCanonical[entry.canonical].occurrences.push({
          text: matchedText,
          startOffset: startOffset,
          endOffset: endOffset,
          sentenceText: sent ? sent.text : originalText.slice(startOffset, endOffset),
          sentenceStartOffset: sent ? sent.startOffset : startOffset,
          sentenceEndOffset: sent ? sent.endOffset : endOffset
        });
      }
    }

    return order.map(function (key) {
      return groupsByCanonical[key];
    });
  }

  /**
   * Checks whether a clause contains an ambiguous/unspecific requirement
   * that lacks concrete scope and should go to Requires Review.
   */
  function detectAmbiguousClause(clauseText) {
    var ambiguousPatterns = [
      {
        pattern: /\b(?:integrate|integration|connect|sync)\s+with\s+(?:our|the|existing|current)\s+(?:system|tools?|software|platform|backend|database)\b/i,
        label: 'Unspecified system integration',
        reason: 'Mentions integrating with an existing system without naming the specific platform, API, or data flow.'
      },
      {
        pattern: /\b(?:better|improved|modernized|updated|refreshed)\s+(?:experience|ux|ui|design|workflow|look|feel|interface|navigation)\b/i,
        label: 'Subjective UX/UI improvement',
        reason: 'Describes a qualitative design/UX improvement without concrete changes or measurable criteria.'
      },
      {
        pattern: /\b(?:handle|manage|support)\s+(?:everything|all\s+of\s+that|the\s+rest|things|stuff|onboarding|workflows?)\b/i,
        label: 'Broad functional expectation',
        reason: 'Too broad to estimate or build without breaking down exact steps and user roles.'
      },
      {
        pattern: /\b(?:some|various|several|a\s+few)\s+(?:pages?|screens?|features?|sections?|tools?|integrations?)\b/i,
        label: 'Unquantified pages or features',
        reason: 'Does not specify exact page names, screen count, or concrete feature requirements.'
      },
      {
        pattern: /\b(?:make\s+it|should\s+be|needs\s+to\s+be|want\s+it\s+to\s+be)\s+(?:modern|professional|simple|easy|user[\s-]+friendly|clean|sleek|intuitive|fast|affordable)\b/i,
        label: 'Qualitative non-functional goal',
        reason: 'States a subjective quality goal rather than an actionable technical or design specification.'
      }
    ];

    for (var i = 0; i < ambiguousPatterns.length; i++) {
      if (ambiguousPatterns[i].pattern.test(clauseText)) {
        return ambiguousPatterns[i];
      }
    }
    return null;
  }

  /**
   * Checks if a clause contains a negation specifically targeting a catalog item.
   */
  function isTopicNegatedInClause(clauseText, matchIndex) {
    var prefix = clauseText.slice(0, matchIndex);

    // If the item is immediately inside a location phrase after another noun
    // (e.g., "no user login on the main dashboard"), it is a location, not negated.
    if (/\b(?:on|in|at|inside|within)\s+(?:the\s+|our\s+|each\s+|every\s+)?(?:main\s+|current\s+|existing\s+)?$/i.test(prefix)) {
      return false;
    }

    // Stop looking backward if a new positive requirement verb precedes the term
    // (e.g., "No blog, we must include a contact form").
    var positiveReset = /\b(?:we\s+need|we\s+want|must\s+(?:have|include)|should\s+(?:have|include)|need\s+(?:a|an)|include\s+(?:a|an))\b/gi;
    var searchStart = 0;
    var m;
    while ((m = positiveReset.exec(prefix)) !== null) {
      // Only reset if the positive verb itself is not immediately negated (e.g. "do not need")
      var beforeVerb = prefix.slice(Math.max(0, m.index - 20), m.index);
      if (!NEGATION_PATTERN.test(beforeVerb)) {
        searchStart = m.index;
      }
    }

    var relevantPrefix = prefix.slice(searchStart);
    if (NEGATION_PATTERN.test(relevantPrefix)) {
      return true;
    }

    // Also check trailing negation like "Blog is not needed" or "Login not required".
    var suffix = clauseText.slice(matchIndex, matchIndex + 45);
    if (/\b(?:is\s+not\s+needed|not\s+needed|not\s+required|is\s+not\s+required|won't\s+be\s+needed)\b/i.test(suffix)) {
      return true;
    }
    return false;
  }

  /**
   * Checks whether a clause has a generic explicit requirement pattern not in catalog,
   * e.g. "We need an invoice generator" or "Must include a donor leaderboard".
   */
  function extractCustomExplicitRequirement(clauseText) {
    var cueMatch = /\b(?:we\s+need|client\s+needs|must\s+(?:have|include|support|provide)|requires?|need\s+(?:a|an|to\s+(?:add|build|include|create))|should\s+include|include\s+(?:a|an))\s+([^.;!?]+)/i.exec(clauseText);
    if (!cueMatch) {
      return null;
    }

    var phrase = cueMatch[1].trim();
    // If phrase has a comma separating an independent clause (e.g. ", we also..."), trim after that comma
    phrase = phrase.replace(/,\s+(?:so|and|but|which|finished|done|ready|asap|etc\b).*$/i, '').trim();
    // Strip trailing timeline/delivery suffixes like "finished ASAP", "built soon", "if possible"
    phrase = phrase.replace(/\b(?:finished|completed|built|created|launched|delivered|done|ready)?\s*\b(?:asap|soon|quickly|if\s+possible|maybe|ideally|for\s+now|by\s+\w+|within\s+\d+\s+\w+)\b.*$/i, '').trim();
    phrase = phrase.replace(/\b(?:finished|completed|done|ready)\s*$/i, '').trim();
    if (phrase.length < 4 || phrase.length > 70) {
      return null;
    }

    // Reject purely vague, adjective-only, generic project-level, or pronoun phrases
    if (/^(?:it|this|that|them|things|stuff|something|everything|one|more|help)$/i.test(phrase)) {
      return null;
    }
    if (/^(?:(?:a|an|the|very|really|super|new|modern|professional|simple|easy|clean|sleek|nice|good|great|fast|affordable|cheap|user[\s-]+friendly|intuitive|engaging|streamlined|robust|scalable|basic|full|complete)[\s,]+)*(?:website|web\s+site|site|web\s*app|mobile\s+app|app|application|platform|redesign|project|system|solution|some\s+pages|a\s+few\s+pages)?$/i.test(phrase)) {
      return null;
    }

    // Determine category heuristically
    var category = /\b(?:page|screen|view|section)\b/i.test(phrase) ? 'Page' : 'Feature';
    var cleanLabel = phrase.charAt(0).toUpperCase() + phrase.slice(1);
    return {
      label: cleanLabel,
      topic: 'custom_' + phrase.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
      category: category
    };
  }

  /**
   * Extracts requirements from sentences and classifies them into:
   * - confirmed (explicit, non-negated, non-hedged, high confidence)
   * - requires_review (negated exclusions, hedged/tentative, or low-confidence/ambiguous)
   */
  function extractRequirements(sentences) {
    var requirements = [];
    var seenConfirmedTopics = {};
    var seenReviewKeys = {};
    var topicMentions = []; // Used later for contradiction detection

    for (var s = 0; s < sentences.length; s++) {
      var sentence = sentences[s];
      var clauses = splitClauses(sentence);

      for (var c = 0; c < clauses.length; c++) {
        var clause = clauses[c];
        var clauseText = clause.text;
        var hasGlobalNegation = NEGATION_PATTERN.test(clauseText);
        var hasHedge = HEDGE_PATTERN.test(clauseText);
        var hasReqCue = REQUIREMENT_CUE_PATTERN.test(clauseText);
        var matchedAnyCatalog = false;

        for (var k = 0; k < REQUIREMENT_CATALOG.length; k++) {
          var item = REQUIREMENT_CATALOG[k];
          var match = item.pattern.exec(clauseText);
          if (!match) {
            continue;
          }

          matchedAnyCatalog = true;
          var negated = isTopicNegatedInClause(clauseText, match.index);

          topicMentions.push({
            topic: item.topic,
            label: item.label,
            category: item.category,
            negated: negated,
            hedged: hasHedge,
            sentence: sentence,
            clause: clause
          });

          if (negated) {
            var negKey = 'neg:' + item.topic;
            if (!seenReviewKeys[negKey]) {
              seenReviewKeys[negKey] = true;
              requirements.push({
                id: makeId('req', requirements.length),
                text: 'Exclusion / Do NOT include: ' + item.label,
                topic: item.topic,
                category: item.category,
                classification: 'requires_review',
                confidence: 'low',
                confidenceScore: 0.45,
                isNegated: true,
                reason: 'Negative phrasing detected ("' + clauseText + '"). Not added as a confirmed positive requirement — confirm explicit out-of-scope boundary.',
                sourceSentence: sentence.text,
                startOffset: sentence.startOffset,
                endOffset: sentence.endOffset
              });
            }
          } else if (hasHedge) {
            var hedgeKey = 'hedge:' + item.topic;
            if (!seenReviewKeys[hedgeKey]) {
              seenReviewKeys[hedgeKey] = true;
              requirements.push({
                id: makeId('req', requirements.length),
                text: item.label + ' (tentative)',
                topic: item.topic,
                category: item.category,
                classification: 'requires_review',
                confidence: 'low',
                confidenceScore: 0.45,
                isNegated: false,
                reason: 'Tentative or conditional wording detected — clarify whether this is in scope for MVP or optional.',
                sourceSentence: sentence.text,
                startOffset: sentence.startOffset,
                endOffset: sentence.endOffset
              });
            }
          } else {
            if (!seenConfirmedTopics[item.topic]) {
              seenConfirmedTopics[item.topic] = true;
              var score = hasReqCue ? 0.92 : 0.80;
              requirements.push({
                id: makeId('req', requirements.length),
                text: item.label,
                topic: item.topic,
                category: item.category,
                classification: 'confirmed',
                confidence: 'high',
                confidenceScore: score,
                isNegated: false,
                reason: 'Explicitly stated in client request.',
                sourceSentence: sentence.text,
                startOffset: sentence.startOffset,
                endOffset: sentence.endOffset
              });
            }
          }
        }

        // Check ambiguous / low-confidence statements even if nothing specific matched (or alongside generic cues)
        var ambiguous = detectAmbiguousClause(clauseText);
        if (ambiguous && !matchedAnyCatalog) {
          var ambKey = 'amb:' + ambiguous.label + ':' + sentence.startOffset;
          if (!seenReviewKeys[ambKey]) {
            seenReviewKeys[ambKey] = true;
            requirements.push({
              id: makeId('req', requirements.length),
              text: ambiguous.label + ': "' + clauseText + '"',
              topic: 'ambiguous',
              category: 'Unclear Scope',
              classification: 'requires_review',
              confidence: 'low',
              confidenceScore: 0.40,
              isNegated: hasGlobalNegation,
              reason: ambiguous.reason,
              sourceSentence: sentence.text,
              startOffset: sentence.startOffset,
              endOffset: sentence.endOffset
            });
          }
        } else if (!matchedAnyCatalog) {
          // Check for negated non-catalog clause (e.g. "Don't add popups")
          if (hasGlobalNegation && hasReqCue) {
            var negClauseKey = 'negclause:' + sentence.startOffset + ':' + clause.startOffset;
            if (!seenReviewKeys[negClauseKey]) {
              seenReviewKeys[negClauseKey] = true;
              requirements.push({
                id: makeId('req', requirements.length),
                text: 'Exclusion / Negative constraint: "' + clauseText + '"',
                topic: 'exclusion',
                category: 'Constraint',
                classification: 'requires_review',
                confidence: 'low',
                confidenceScore: 0.45,
                isNegated: true,
                reason: 'Negative statement detected — confirm out-of-scope constraint with client.',
                sourceSentence: sentence.text,
                startOffset: sentence.startOffset,
                endOffset: sentence.endOffset
              });
            }
          } else if (!hasGlobalNegation && hasReqCue) {
            var customReq = extractCustomExplicitRequirement(clauseText);
            if (customReq) {
              if (hasHedge) {
                var customRevKey = 'crev:' + customReq.topic;
                if (!seenReviewKeys[customRevKey]) {
                  seenReviewKeys[customRevKey] = true;
                  requirements.push({
                    id: makeId('req', requirements.length),
                    text: customReq.label,
                    topic: customReq.topic,
                    category: customReq.category,
                    classification: 'requires_review',
                    confidence: 'low',
                    confidenceScore: 0.50,
                    isNegated: false,
                    reason: 'Tentative phrasing lowers extraction confidence — confirm with client.',
                    sourceSentence: sentence.text,
                    startOffset: sentence.startOffset,
                    endOffset: sentence.endOffset
                  });
                }
              } else if (!seenConfirmedTopics[customReq.topic]) {
                // Custom non-catalog item: check if phrasing is strong ("must", "need", "require") vs lower confidence
                var strongCue = /\b(?:must|need(?:s)?|require(?:s)?|include)\b/i.test(clauseText);
                if (strongCue) {
                  seenConfirmedTopics[customReq.topic] = true;
                  requirements.push({
                    id: makeId('req', requirements.length),
                    text: customReq.label,
                    topic: customReq.topic,
                    category: customReq.category,
                    classification: 'confirmed',
                    confidence: 'medium',
                    confidenceScore: 0.78,
                    isNegated: false,
                    reason: 'Explicitly requested using directive phrasing.',
                    sourceSentence: sentence.text,
                    startOffset: sentence.startOffset,
                    endOffset: sentence.endOffset
                  });
                } else {
                  var weakKey = 'weak:' + customReq.topic;
                  if (!seenReviewKeys[weakKey]) {
                    seenReviewKeys[weakKey] = true;
                    requirements.push({
                      id: makeId('req', requirements.length),
                      text: customReq.label,
                      topic: customReq.topic,
                      category: customReq.category,
                      classification: 'requires_review',
                      confidence: 'low',
                      confidenceScore: 0.55,
                      isNegated: false,
                      reason: 'Extracted from non-standard phrasing with moderate confidence — review before confirming.',
                      sourceSentence: sentence.text,
                      startOffset: sentence.startOffset,
                      endOffset: sentence.endOffset
                    });
                  }
                }
              }
            } else if (hasHedge) {
              var hedgeOnlyKey = 'hedgeonly:' + sentence.startOffset + ':' + clause.startOffset;
              if (!seenReviewKeys[hedgeOnlyKey]) {
                seenReviewKeys[hedgeOnlyKey] = true;
                requirements.push({
                  id: makeId('req', requirements.length),
                  text: 'Uncertain statement: "' + clauseText + '"',
                  topic: 'uncertain',
                  category: 'Unclear Scope',
                  classification: 'requires_review',
                  confidence: 'low',
                  confidenceScore: 0.35,
                  isNegated: false,
                  reason: 'Hedged or uncertain language prevents confirming a requirement.',
                  sourceSentence: sentence.text,
                  startOffset: sentence.startOffset,
                  endOffset: sentence.endOffset
                });
              }
            }
          }
        }
      }
    }

    return {
      requirements: requirements,
      topicMentions: topicMentions
    };
  }

  /**
   * Evaluates the 5 baseline decision categories without assuming missing data.
   */
  function extractMissingDecisions(originalText, sentences, requirements) {
    var results = [];

    // 1. Pages
    var confirmedPages = requirements.filter(function (r) {
      return r.classification === 'confirmed' && r.category === 'Page';
    });
    if (confirmedPages.length > 0) {
      results.push({
        id: 'decision-pages',
        category: 'Pages',
        status: 'resolved',
        evidenceText: confirmedPages[0].sourceSentence,
        startOffset: confirmedPages[0].startOffset,
        endOffset: confirmedPages[0].endOffset,
        detail: confirmedPages.map(function (p) { return p.text; }).join(', ')
      });
    } else {
      results.push({
        id: 'decision-pages',
        category: 'Pages',
        status: 'missing',
        evidenceText: null,
        startOffset: null,
        endOffset: null,
        detail: '[TBD] — No specific pages or screens were explicitly confirmed.'
      });
    }

    // 2. Features
    var confirmedFeatures = requirements.filter(function (r) {
      return r.classification === 'confirmed' && (r.category === 'Feature' || r.category === 'Integration');
    });
    if (confirmedFeatures.length > 0) {
      results.push({
        id: 'decision-features',
        category: 'Features',
        status: 'resolved',
        evidenceText: confirmedFeatures[0].sourceSentence,
        startOffset: confirmedFeatures[0].startOffset,
        endOffset: confirmedFeatures[0].endOffset,
        detail: confirmedFeatures.map(function (f) { return f.text; }).join(', ')
      });
    } else {
      results.push({
        id: 'decision-features',
        category: 'Features',
        status: 'missing',
        evidenceText: null,
        startOffset: null,
        endOffset: null,
        detail: '[TBD] — No concrete functional features were explicitly confirmed.'
      });
    }

    // Helper for sentence-level baseline category match
    function findSentenceMatch(pattern) {
      for (var i = 0; i < sentences.length; i++) {
        var sent = sentences[i];
        if (pattern.test(sent.text) && !/\b(?:not\s+sure|unsure|tbd|to\s+be\s+decided)\b/i.test(sent.text)) {
          return sent;
        }
      }
      return null;
    }

    // 3. Content Owner
    var ownerSent = findSentenceMatch(CONTENT_OWNER_PATTERN);
    if (ownerSent) {
      results.push({
        id: 'decision-content-owner',
        category: 'Content Owner',
        status: 'resolved',
        evidenceText: ownerSent.text,
        startOffset: ownerSent.startOffset,
        endOffset: ownerSent.endOffset,
        detail: ownerSent.text
      });
    } else {
      results.push({
        id: 'decision-content-owner',
        category: 'Content Owner',
        status: 'missing',
        evidenceText: null,
        startOffset: null,
        endOffset: null,
        detail: '[TBD] — Content, copy, and media ownership is not specified.'
      });
    }

    // 4. Deadline
    var deadlineSent = findSentenceMatch(DEADLINE_PATTERN);
    if (deadlineSent) {
      results.push({
        id: 'decision-deadline',
        category: 'Deadline',
        status: 'resolved',
        evidenceText: deadlineSent.text,
        startOffset: deadlineSent.startOffset,
        endOffset: deadlineSent.endOffset,
        detail: deadlineSent.text
      });
    } else {
      results.push({
        id: 'decision-deadline',
        category: 'Deadline',
        status: 'missing',
        evidenceText: null,
        startOffset: null,
        endOffset: null,
        detail: '[TBD] — No concrete delivery date or timeline milestone provided.'
      });
    }

    // 5. Definition of Done
    var dodSent = findSentenceMatch(DEFINITION_OF_DONE_PATTERN);
    if (dodSent) {
      results.push({
        id: 'decision-dod',
        category: 'Definition of Done',
        status: 'resolved',
        evidenceText: dodSent.text,
        startOffset: dodSent.startOffset,
        endOffset: dodSent.endOffset,
        detail: dodSent.text
      });
    } else {
      results.push({
        id: 'decision-dod',
        category: 'Definition of Done',
        status: 'missing',
        evidenceText: null,
        startOffset: null,
        endOffset: null,
        detail: '[TBD] — Acceptance, testing, and launch completion criteria are missing.'
      });
    }

    return results;
  }

  /**
   * Detects contradictory statements while preserving exact source evidence
   * and character offsets for both sides of the conflict.
   */
  function extractContradictions(sentences, topicMentions) {
    var contradictions = [];
    var seenPairs = {};

    function addContradiction(key, summary, detail, sentA, sentB) {
      if (seenPairs[key]) {
        return;
      }
      seenPairs[key] = true;
      contradictions.push({
        id: makeId('conflict', contradictions.length),
        summary: summary,
        detail: detail,
        evidenceA: {
          text: sentA.text,
          startOffset: sentA.startOffset,
          endOffset: sentA.endOffset
        },
        evidenceB: {
          text: sentB.text,
          startOffset: sentB.startOffset,
          endOffset: sentB.endOffset
        }
      });
    }

    // 1. Direct topic polarity conflicts (e.g., positive mention vs negated mention of same topic)
    var byTopic = {};
    for (var i = 0; i < topicMentions.length; i++) {
      var m = topicMentions[i];
      if (!byTopic[m.topic]) {
        byTopic[m.topic] = { positive: [], negative: [] };
      }
      if (m.negated) {
        byTopic[m.topic].negative.push(m);
      } else {
        byTopic[m.topic].positive.push(m);
      }
    }

    var topics = Object.keys(byTopic);
    for (var t = 0; t < topics.length; t++) {
      var topicKey = topics[t];
      var group = byTopic[topicKey];
      if (group.positive.length > 0 && group.negative.length > 0) {
        var pos = group.positive[0];
        var neg = group.negative[0];
        addContradiction(
          'topic:' + topicKey,
          'Conflicting requirement for "' + pos.label + '"',
          'One statement requests "' + pos.label + '" while another excludes or negates it.',
          pos.sentence,
          neg.sentence
        );
      }
    }

    // 2. Semantic / constraint conflict pairs across sentences
    var conflictRules = [
      {
        key: 'timeline_urgency',
        summary: 'Conflicting timeline urgency',
        detail: 'Request states both urgent/ASAP delivery and no rush / flexible timeline.',
        patternA: /\b(?:asap|urgent(?:ly)?|right\s+away|immediately|this\s+week)\b/i,
        patternB: /\b(?:no\s+rush|not\s+urgent|flexible\s+timeline|no\s+hard\s+deadline|whenever)\b/i
      },
      {
        key: 'single_vs_multipage',
        summary: 'Single-page vs. multi-page conflict',
        detail: 'Request mentions a single/one-page site alongside multi-page expectations.',
        patternA: /\b(?:one[\s-]+page|single[\s-]+page)\b/i,
        patternB: /\b(?:multi[\s-]+page|multiple\s+pages|blog|product\s+catalog|checkout\s+page|member\s+portal)\b/i
      },
      {
        key: 'static_vs_dynamic',
        summary: 'Static/no-backend vs. dynamic feature conflict',
        detail: 'Request asks for a static or brochure site with no backend while also requesting dynamic server-backed features.',
        patternA: /\b(?:static\s+(?:site|website)|brochure\s+(?:site|website)\s+only|no\s+backend|no\s+database|no\s+online\s+(?:selling|payments?))\b/i,
        patternB: /\b(?:user\s+(?:accounts?|authentication|login)|database|online\s+checkout|payment\s+gateway|stripe|paypal|inventory\s+management|live\s+chat)\b/i
      },
      {
        key: 'budget_vs_complex',
        summary: 'Low-budget vs. high-complexity scope conflict',
        detail: 'Request pairs minimal/cheap budget expectations with complex custom platform features.',
        patternA: /\b(?:cheap|low\s+budget|minimal\s+budget|tight\s+budget|very\s+basic\s+budget)\b/i,
        patternB: /\b(?:custom\s+enterprise|native\s+ios\s+and\s+android|ai[\s-]+powered|real[\s-]+time\s+sync|custom\s+erp)\b/i
      },
      {
        key: 'content_ownership_conflict',
        summary: 'Conflicting content ownership statements',
        detail: 'Request contains conflicting statements about whether the client or builder provides copy/content.',
        patternA: /\b(?:we|client|our\s+team)\s+will\s+(?:provide|supply|write)\s+(?:all\s+)?(?:the\s+)?(?:copy|content|text)\b/i,
        patternB: /\b(?:you|agency|designer|developer)\s+(?:will\s+|need\s+to\s+|should\s+)?(?:write|create|provide)\s+(?:all\s+)?(?:the\s+)?(?:copy|content|text)\b/i
      },
      {
        key: 'branding_overhaul_vs_keep',
        summary: 'Brand preservation vs. complete redesign conflict',
        detail: 'Request asks both to keep the existing design/brand untouched and to perform a complete overhaul.',
        patternA: /\b(?:keep\s+(?:the\s+)?existing\s+(?:design|branding|look)|do\s+not\s+change\s+(?:the\s+)?(?:design|branding))\b/i,
        patternB: /\b(?:complete\s+(?:redesign|overhaul|rebrand)|start\s+from\s+scratch)\b/i
      }
    ];

    for (var r = 0; r < conflictRules.length; r++) {
      var rule = conflictRules[r];
      var matchA = null;
      var matchB = null;

      for (var j = 0; j < sentences.length; j++) {
        if (!matchA && rule.patternA.test(sentences[j].text)) {
          matchA = sentences[j];
        }
        if (!matchB && rule.patternB.test(sentences[j].text)) {
          matchB = sentences[j];
        }
      }

      if (matchA && matchB) {
        addContradiction(rule.key, rule.summary, rule.detail, matchA, matchB);
      }
    }

    return contradictions;
  }

  /**
   * Main entry point: parses a client request string into structured evidence.
   */
  function parseRequest(rawText) {
    var originalText = typeof rawText === 'string' ? rawText : '';
    if (originalText.trim().length === 0) {
      return {
        originalRequest: originalText,
        sentences: [],
        requirements: [],
        vagueExpressions: [],
        missingDecisions: BASELINE_CATEGORIES.map(function (cat, idx) {
          return {
            id: 'decision-' + idx,
            category: cat,
            status: 'missing',
            evidenceText: null,
            startOffset: null,
            endOffset: null,
            detail: '[TBD] — No client request provided.'
          };
        }),
        contradictions: []
      };
    }

    var sentences = segmentSentences(originalText);
    var reqResult = extractRequirements(sentences);
    var vagueExpressions = extractVagueExpressions(originalText, sentences);
    var missingDecisions = extractMissingDecisions(originalText, sentences, reqResult.requirements);
    var contradictions = extractContradictions(sentences, reqResult.topicMentions);

    return {
      originalRequest: originalText,
      sentences: sentences,
      requirements: reqResult.requirements,
      vagueExpressions: vagueExpressions,
      missingDecisions: missingDecisions,
      contradictions: contradictions
    };
  }

  var Parser = {
    BASELINE_CATEGORIES: BASELINE_CATEGORIES,
    segmentSentences: segmentSentences,
    parseRequest: parseRequest
  };

  root.BriefReady = root.BriefReady || {};
  root.BriefReady.Parser = Parser;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Parser;
  }
})(typeof window !== 'undefined' ? window : globalThis);
