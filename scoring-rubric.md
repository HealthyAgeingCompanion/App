# Scoring rubric for "Where you stand today"

**DRAFT for Sir Muir Gray's approval. Not yet reviewed.**

This file decides how the app scores each area of a person's life from 1 to 5 for
the bar chart at the top of their plan. The app reads this file every time it
starts, and the AI is told to follow it exactly. You can edit the wording freely.
After an edit, the app needs restarting (on Render: "Manual Deploy").

## How the scores are used

- A score is a rough guide to where effort pays most. It is not a measurement
  and not a medical test, and the chart says so.
- 1 means this area needs the most help. 5 means it is going well.
- The AI scores an area only from what the person actually said. If an area never
  came up in the conversation, it gets no score and no bar. It must never guess a
  middle value.
- The AI may use 2 and 4 for answers that fall between the descriptions below.
- Scores of 1 or 2 are shown in orange with the word "Priority".

## Rules for editing this file

- Each area starts with a line beginning `## Area:`, then the name people see,
  then the app's internal name in brackets. Please leave the bracketed names as
  they are. The app uses them to match scores to the chart.
- Under each area, keep the three lines starting `1:`, `3:` and `5:`.
- To add a new area, copy a whole block and give it a new bracketed name in
  lower case, with no spaces (use _ instead).

---

## Area: Strength (strength)

One of Muir's 4 S's. Muscle power for stairs, getting up from a chair, carrying shopping.

1: Struggles to get up from a chair without using their arms, avoids stairs, or finds carrying shopping hard. Does no strength work.
3: Manages stairs and shopping without much trouble, but does no regular strength work, or only now and then.
5: Does strength work (weights, bands, heavy gardening, a strength class) on two or more days a week. Stairs and carrying are easy.

## Area: Stamina (stamina)

One of Muir's 4 S's. Heart and lung fitness for sustained activity such as walking.

1: Walks very little, or gets out of breath after one flight of stairs or a short walk.
3: Walks most days, but less than about 150 minutes of brisk activity a week, or only at a gentle pace.
5: Does about 150 minutes or more of brisk activity a week, and can walk briskly for half an hour comfortably.

## Area: Suppleness (suppleness)

One of Muir's 4 S's. Flexibility and range of movement for reaching, bending and dressing.

1: Finds reaching, bending or dressing (socks, shoes, a high shelf) hard, or is stiff most of the day.
3: Some stiffness, but manages everyday tasks. Does no regular stretching.
5: Moves freely and does something that keeps them supple (stretching, yoga, swimming, Pilates) most weeks.

## Area: Skill and balance (skill)

One of Muir's 4 S's. Balance and coordination, to avoid falls and move confidently.

1: Has had a fall in the past year, feels unsteady, holds on to furniture, or is afraid of falling.
3: Steady on flat ground but a bit wobbly on stairs, kerbs or uneven ground. Does no balance practice.
5: Feels steady on their feet and does something that trains balance (tai chi, dancing, standing on one leg, bowls).

## Area: Sleep (sleep)

1: Regularly sleeps under 6 hours, or wakes most nights and feels tired during the day.
3: Sleeps about 6 to 7 hours, with some poor nights.
5: Sleeps 7 to 9 hours most nights and usually wakes feeling rested.

## Area: Company (company)

Social contact and a sense of purpose.

1: Rarely sees or speaks to anyone, or says they often feel lonely.
3: Has some regular contact (family, a friend, one group) but would like more, or has little to get them out of the house.
5: Sees people they value on most days, or belongs to groups they enjoy.

## Area: Food and drink (food_and_drink)

1: Often skips meals, eats little fruit, vegetables or protein, or drinks well above 14 units of alcohol a week.
3: Mostly regular meals with some gaps (little fruit and vegetables, or little protein), or a drink most evenings.
5: Regular, varied meals with plenty of fruit, vegetables and protein, and alcohol within 14 units a week.

## Area: Mind and memory (memory)

Keeping the mind active. The app does not judge memory problems: any memory worry goes to the GP note, not this score.

If the person says their memory is fine, that counts as an answer: score at least 3, and 5 if they also keep their mind active. *(Added 18 December, draft for Muir.)*

1: Rarely does anything that challenges the mind, and says their days feel empty or unstimulating.
3: Does some reading, puzzles or hobbies, but little that is new or challenging.
5: Regularly learns new things or takes on mental challenges (a language, an instrument, a course, a demanding hobby).
