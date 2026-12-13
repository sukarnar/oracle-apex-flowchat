// Owner: Sukarna Chinchod
// A small built-in document collection, "sample_policies", for the designer's Test tab, the Knowledge tab
// outside APEX, the Policy chat sample and the tests. Fictional policies of a fictional company.
(function (global) {
  'use strict';
  var SAMPLE_KNOWLEDGE = {
    collections: {
      sample_policies: {
        title: 'Sample HR policies',
        description: 'Leave, travel and expenses policies of Example Corp (fictional, for testing).',
        documents: [
          { id: 'leave_policy', title: 'Leave policy', text: [
            '# Annual leave',
            'Full-time employees get 25 days of annual leave per calendar year, plus public holidays.',
            'Part-time employees get a pro-rata share based on their contracted hours.',
            'Leave is requested in the HR portal at least two weeks before the first day off.',
            '',
            '# Carrying over leave',
            'Up to 5 unused days can be carried over into the next year. Carried-over days must be taken by 31 March,',
            'after which they are lost. More than 5 days can be carried over only with written approval from HR.',
            '',
            '# Sick leave',
            'Tell your manager before 10:00 on the first day of sickness. From the fourth day a doctor\'s note is needed.',
            'Sick days do not reduce annual leave.'
          ].join('\n') },
          { id: 'travel_policy', title: 'Travel policy', text: [
            '# Booking travel',
            'All business trips are booked through the travel desk at least 10 working days ahead.',
            'Trips abroad need approval from your manager and a completed security briefing.',
            '',
            '# Class of travel',
            'Trains and flights are booked in economy class. Business class is allowed only for flights longer than 6 hours.',
            '',
            '# Hotels',
            'Hotels up to 150 EUR per night are approved automatically; more expensive hotels need manager approval.'
          ].join('\n') },
          { id: 'expenses_policy', title: 'Expenses policy', text: [
            '# Submitting expenses',
            'Expenses are claimed in the expenses app within 30 days, with a photo of every receipt.',
            'Claims over 500 EUR are checked by Finance before payment.',
            '',
            '# Meals',
            'Meals during business travel are paid up to 40 EUR per day. Alcohol is never paid.',
            '',
            '# Mileage',
            'Use of a private car is paid at 0.30 EUR per kilometre when no train connection is practical.'
          ].join('\n') }
        ]
      }
    }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = SAMPLE_KNOWLEDGE;
  else global.FlowChatSampleKnowledge = SAMPLE_KNOWLEDGE;
})(typeof window !== 'undefined' ? window : globalThis);
