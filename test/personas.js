// Three made-up people for testing the visual report without a real AI key.
// Each has their answers, the plan the AI "writes", and the structured data
// the AI "returns", including deliberate mistakes (numbers the person never
// gave, a figure that isn't in the plan) that the server's checks must drop.

module.exports = {
  Geoffrey: {
    intake: { name: "Geoffrey", ageBand: "70-74", location: "Cambridge", gender: "Male" },
    answers: [
      "I walk the dog for about 45 minutes every morning, briskly, and I take the stairs everywhere.",
      "I go to a strength class at the leisure centre twice a week, weights and resistance bands.",
      "Balance is fine on the flat but I'm a bit wobbly on uneven ground when I'm out hiking.",
      "Bit stiff in the mornings, I can't touch my toes any more but I manage everything.",
      "I sleep about seven and a half hours, usually wake up rested.",
      "Porridge for breakfast, lots of veg, fish twice a week. A glass of wine with dinner at weekends.",
      "I play bowls with friends on Saturdays and sing in a church choir, so I'm out most days.",
      "I'd like to keep hiking in the Lake District with my grandchildren.",
      "Blood pressure tablets, that's all.",
    ],
    plan: `Thank you, Geoffrey. You're in very good shape, so this plan is about keeping your reserve for the hills.

## Your plan

1. **Train your balance for the hills (Skill).** You're steady on the flat but wobbly on uneven ground, which is exactly where falls happen. Balance training brings about 20% fewer falls in people your age. Today: stand on one leg while you brush your teeth, holding the basin, and do it every day.
2. **Loosen up in the mornings (Suppleness).** Morning stiffness makes reaching and bending harder over time, and 10 minutes of stretching on weekdays keeps you moving freely. Today: try five minutes of gentle stretches before the dog walk.
3. **Keep the hiking going (Stamina).** Your walking already beats the 150-minute guideline. Adding hills keeps the reserve you need for the Lake District. Today: pick a route with one steep hill for Saturday.

### Activities worth trying

- **Tai chi**: slow, flowing movement that trains balance on uneven ground.
- **Yoga**: eases the morning stiffness you mentioned.
- **A walking group**: longer, hillier routes with company, good practice for the Lakes.

### Places near you

- [Cambridge U3A](https://www.u3a.org.uk/): runs tai chi and walking groups; check their current timetable.
- [Better Parkside Pools and Gym](https://www.better.org.uk/): lists yoga classes for older adults.
- I couldn't find a specific hill-walking group for over-70s; the Ramblers website lists local walks.

Worth raising with your GP: ask whether your blood pressure tablets could make you light-headed on steep climbs.`,
    raw: {
      goals: ["keep hiking in the Lake District with my grandchildren"],
      scores: [
        { area: "strength", score: 5, evidence: "strength class at the leisure centre twice a week" },
        { area: "stamina", score: 5, evidence: "walk the dog for about 45 minutes every morning" },
        { area: "skill", score: 3, evidence: "a bit wobbly on uneven ground" },
        { area: "suppleness", score: 3, evidence: "I can't touch my toes any more" },
        { area: "sleep", score: 5, evidence: "I sleep about seven and a half hours" },
        { area: "company", score: 5, evidence: "so I'm out most days" },
        { area: "food_and_drink", score: 4, evidence: "lots of veg, fish twice a week" },
      ],
      week: {
        activity_minutes_per_week: { value: 315, evidence: "about 45 minutes every morning" },
        strength_days_per_week: { value: 2, evidence: "strength class at the leisure centre twice a week" },
        sleep_hours_per_night: { value: 7.5, evidence: "I sleep about seven and a half hours" },
      },
      changes: [
        {
          title: "Train your balance for the hills (Skill).", area: "skill",
          reason: "You're steady on the flat but wobbly on uneven ground, which is exactly where falls happen.",
          today: "Stand on one leg while you brush your teeth, holding the basin, and do it every day.",
          stat: { value: "20%", label: "fewer falls in people your age" },
          drawings: [], planner: { label: "Skill: one-leg stands", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] },
        },
        {
          title: "Loosen up in the mornings", area: "suppleness",
          reason: "Morning stiffness makes reaching and bending harder over time, and 10 minutes of stretching on weekdays keeps you moving freely.",
          today: "Try five minutes of gentle stretches before the dog walk.",
          // Planted fault: a recommended amount in the big-number box.
          stat: { value: "10 minutes", label: "of stretching on weekdays" },
          drawings: [], planner: { label: "Suppleness: 10 minutes stretching", days: ["mon", "tue", "wed", "thu", "fri"] },
        },
        {
          title: "Keep the hiking going", area: "stamina",
          reason: "Your walking already beats the 150-minute guideline. Adding hills keeps the reserve you need for the Lake District.",
          today: "Pick a route with one steep hill for Saturday.",
          stat: null, drawings: [], planner: { label: "Stamina: a hilly walk", days: ["sat"] },
        },
      ],
      activities: [
        { title: "Tai chi", why: "Slow, flowing movement that trains balance on uneven ground.", image_key: "tai_chi" },
        { title: "Yoga", why: "Eases the morning stiffness you mentioned.", image_key: "yoga" },
        { title: "A walking group", why: "Longer, hillier routes with company, good practice for the Lakes.", image_key: "walking_group" },
      ],
      gp_note: "Worth raising with your GP: ask whether your blood pressure tablets could make you light-headed on steep climbs.",
    },
  },

  Margaret: {
    intake: { name: "Margaret", ageBand: "75-79", location: "Swindon", gender: "Female" },
    answers: [
      "Not much really. I walk to the corner shop twice a week, it's about 10 minutes.",
      "Stairs are hard. I have to push myself up out of the chair with my arms.",
      "I had a fall last winter in the garden. I hold on to the furniture now.",
      "I can't reach my feet to put my socks on without a struggle.",
      "I sleep about 5 hours, I wake up a lot in the night.",
      "Toast mostly, I don't cook much for one since Ron died.",
      "I see my daughter once a month. Otherwise I don't really see anyone.",
      "I used to love dancing with Ron. I'd like to be able to get out and about on my own.",
      "Tablets for my heart and something for my bones.",
    ],
    plan: `## Your plan

1. **Build leg strength (Strength).** Getting out of a chair without your arms is the foundation of staying independent, and strength and balance exercise brings 23% fewer falls. Today: stand up from a sturdy chair and sit down slowly, five times, then hold the worktop and rise onto your toes ten times. Do this on Monday, Wednesday and Friday.
2. **Find some company (Company).** Seeing people regularly matters for your health as much as staying active does. Today: ring Age UK Swindon and ask about their Thursday lunch club.
3. **A little more walking (Stamina).** Adding a few minutes each week builds the stamina you need to get about on your own. Today: walk to the shop the long way round on weekdays, holding someone's arm if you need to.
4. **Help your sleep (Sleep).** You sleep about 5 hours and you wake up a lot in the night. Daylight in the morning and a regular bedtime help most people sleep longer. Today: sit by a window with your morning cup of tea, every day.

### Activities worth trying

- **A tea dance**: you loved dancing with Ron, and it brings music, movement and company together.
- **A strength and balance class**: a seated or chair-supported class is the safest way to build up after a fall. Mention your fall to the instructor before you start.
- **A lunch club**: a regular hot meal with other people.

### Places near you

- [Age UK Swindon](https://www.ageuk.org.uk/swindon/): runs a lunch club and can point you to local tea dances.
- [Swindon Borough Council leisure](https://www.swindon.gov.uk/): lists strength and balance classes for older adults.

Worth raising with your GP: your fall last winter and how little you're sleeping, before you start new exercise.`,
    raw: {
      goals: ["be able to get out and about on my own"],
      scores: [
        { area: "strength", score: 1, evidence: "push myself up out of the chair with my arms" },
        { area: "skill", score: 1, evidence: "I had a fall last winter in the garden" },
        { area: "suppleness", score: 2, evidence: "I can't reach my feet to put my socks on" },
        { area: "stamina", score: 1, evidence: "I walk to the corner shop twice a week" },
        { area: "sleep", score: 1, evidence: "I sleep about 5 hours" },
        { area: "company", score: 1, evidence: "Otherwise I don't really see anyone" },
        { area: "food_and_drink", score: 2, evidence: "Toast mostly" },
      ],
      week: {
        activity_minutes_per_week: { value: 20, evidence: "twice a week, it's about 10 minutes" },
        // Mistake to catch: she never mentioned strength work.
        strength_days_per_week: { value: 0, evidence: "Not much really" },
        sleep_hours_per_night: { value: 5, evidence: "I sleep about 5 hours" },
      },
      changes: [
        {
          title: "Build leg strength (Strength).", area: "strength",
          reason: "Getting out of a chair without your arms is the foundation of staying independent.",
          today: "Stand up from a sturdy chair and sit down slowly, five times, then hold the worktop and rise onto your toes ten times.",
          stat: { value: "23%", label: "fewer falls" },
          drawings: ["sit_to_stand", "heel_raise"], planner: { label: "Strength: chair and toes", days: ["mon", "wed", "fri"] },
        },
        {
          title: "Find some company (Company).", area: "company",
          reason: "Seeing people regularly matters for your health as much as staying active does.",
          today: "Ring Age UK Swindon and ask about their Thursday lunch club.",
          stat: null, drawings: [], planner: { label: "Company: lunch club", days: ["thu"] },
        },
        {
          title: "A little more walking (Stamina).", area: "stamina",
          reason: "Adding a few minutes each week builds the stamina you need to get about on your own.",
          today: "Walk to the shop the long way round on weekdays, holding someone's arm if you need to.",
          stat: null, drawings: [], planner: { label: "Stamina: the long way round", days: ["mon", "tue", "wed", "thu", "fri"] },
        },
        {
          title: "Help your sleep (Sleep).", area: "sleep",
          reason: "Daylight in the morning and a regular bedtime help most people sleep longer.",
          today: "Sit by a window with your morning cup of tea, every day.",
          // Planted fault: the person's own figure in the big-number box.
          stat: { value: "5 hours", label: "and you wake up a lot in the night" }, drawings: [], planner: { label: "Sleep: morning daylight", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] },
        },
      ],
      activities: [
        { title: "A tea dance", why: "You loved dancing with Ron, and it brings music, movement and company together.", image_key: "dancing" },
        { title: "A strength and balance class", why: "A seated or chair-supported class is the safest way to build up after a fall. Mention your fall to the instructor before you start.", image_key: "strength_class" },
        { title: "A lunch club", why: "A regular hot meal with other people.", image_key: null },
      ],
      gp_note: "Worth raising with your GP: your fall last winter and how little you're sleeping, before you start new exercise.",
    },
  },

  // The important one: short, vague answers, all in one message, so the plan
  // arrives on the second turn, before web search would normally switch on.
  Pat: {
    intake: { name: "Pat", ageBand: "65-69", location: "Leeds" },
    answers: ["Fine I suppose. Not much exercise. Sleep's ok. Memory is fine. Don't see many people. Just want to keep going."],
    planWithoutSearch: `## Your plan

1. **Start walking (Stamina).** A little daily walking is the simplest way to build stamina. Today: walk for 10 minutes after lunch.
2. **Get out among people (Company).** Company keeps people well as they age. Today: look up one local group and go once this week.
3. **Connection: make singing part of your week (Company).** Singing with others lifts mood. Today: email a local choir to ask about joining.

### Activities worth trying

- **A walking group**: walking and company at once.
- **A community choir**: no experience needed, and very sociable.

### Places near you

I wasn't able to run a local search just now. Your council's leisure centre website and the U3A are good places to look.

Worth raising with your GP: nothing specific came up, but a routine check is worth having if it's been a while.`,
    plan: `## Your plan

1. **Start walking (Stamina).** A little daily walking is the simplest way to build stamina. Today: walk for 10 minutes after lunch on weekdays.
2. **Get out among people (Company).** Company keeps people well as they age. Today: look up one local group and go once this week.
3. **Connection: make singing part of your week (Company).** Singing with others lifts mood. Today: email a local choir to ask about joining.

### Activities worth trying

- **A walking group**: walking and company at once.
- **A community choir**: no experience needed, and very sociable.

### Places near you

- [Leeds U3A](https://www.u3a.org.uk/): has walking and singing groups; check their current list.
- [Leeds Older People's Forum](https://www.opforum.org.uk/): a directory of local groups for over-60s.

Worth raising with your GP: nothing specific came up, but a routine check is worth having if it's been a while.`,
    raw: {
      goals: ["keep going"],
      scores: [
        { area: "stamina", score: 2, evidence: "Not much exercise" },
        { area: "company", score: 2, evidence: "Don't see many people" },
        { area: "sleep", score: 3, evidence: "Sleep's ok" },
        // Mistakes to catch: Pat never said either of these.
        { area: "strength", score: 3, evidence: "I do some weights at home" },
        // A near-quote of "Memory is fine": should now be accepted.
        { area: "memory", score: 3, evidence: "Memory's fine" },
      ],
      week: {
        // Mistakes to catch: Pat gave no numbers at all.
        activity_minutes_per_week: { value: 60, evidence: "Not much exercise" },
        sleep_hours_per_night: { value: 7, evidence: "Sleep's ok" },
        strength_days_per_week: null,
      },
      changes: [
        {
          title: "Start walking", area: "stamina",
          reason: "A little daily walking is the simplest way to build stamina.",
          today: "Walk for 10 minutes after lunch on weekdays.",
          // Mistake to catch: this figure is not in the plan.
          stat: { value: "30%", label: "lower risk of heart disease" },
          drawings: [],
          planner: { label: "Stamina: 10-minute walk", days: ["mon", "tue", "wed", "thu", "fri"] },
        },
        {
          title: "Get out among people", area: "company",
          reason: "Company keeps people well as they age.",
          today: "Look up one local group and go once this week.",
          stat: null, drawings: [], planner: { label: "Company: one group", days: ["wed"] },
        },
        {
          // Planted fault from 18 December: a change with no rhythm and no days.
          title: "Connection: make singing part of your week", area: "company",
          reason: "Singing with others lifts mood.",
          today: "Email a local choir to ask about joining.",
          stat: null, drawings: [], planner: { label: "Connection: email a choir", days: [] },
        },
      ],
      activities: [
        { title: "A walking group", why: "Walking and company at once.", image_key: null },
        { title: "A community choir", why: "No experience needed, and very sociable.", image_key: "choir" },
      ],
      gp_note: "Worth raising with your GP: nothing specific came up, but a routine check is worth having if it's been a while.",
    },
  },
};
