/**
 * BriefReady - Sample Client Request Demos
 * Selecting a demo populates the intake textarea; the user clicks Analyze Request to parse.
 */
(function (root) {
  'use strict';

  var DEMOS = {
    vagueWebsite: {
      id: 'vagueWebsite',
      label: 'Vague Website',
      text: [
        'Hi team, we need a modern, professional website for our consulting business finished ASAP.',
        'It should look clean, simple, and user-friendly so visitors can easily understand what we do.',
        'We want an affordable solution with various pages and contact options, etc.',
        'Maybe add a blog later if possible.'
      ].join(' ')
    },
    ecommerceRequest: {
      id: 'ecommerceRequest',
      label: 'E-commerce Request',
      text: [
        'We need an online store with a Home page, Product catalog page, Product detail pages, Shopping cart page, and Checkout page.',
        'Confirmed features must include search functionality, category filtering, Stripe payment processing, and order tracking.',
        'Do not include a blog or customer reviews.',
        'Our site must be mobile-responsive.',
        'Please make the checkout feel seamless and fast.'
      ].join('\n')
    },
    appRedesign: {
      id: 'appRedesign',
      label: 'App Redesign',
      text: [
        'We want to redesign our customer portal to feel more modern, intuitive, and engaging.',
        'We need a Dashboard screen and User profile screen, plus onboarding flow improvements.',
        'We also want to integrate with our system and handle onboarding in a streamlined way.',
        'Users must have user authentication & accounts, though we want to keep it simple with no user login on the main dashboard.',
        'Ideally include dark mode if time permits, and launch soon.'
      ].join('\n')
    }
  };

  root.BriefReady = root.BriefReady || {};
  root.BriefReady.Demos = DEMOS;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DEMOS;
  }
})(typeof window !== 'undefined' ? window : globalThis);
