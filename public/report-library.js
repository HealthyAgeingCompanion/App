// The fixed picture library, exercise drawings and weekly targets for the
// visual plan report. Both the server and the page read this one file.
//
// To add a picture: put the JPEG in public/images/ and add one line to
// IMAGES below. To swap a picture: replace the file and keep its name, with
// no code change.
(function (root) {
  const LIBRARY = {
    // key: [file in public/images, alt text describing the picture]
    IMAGES: {
      choir: ["hac-choir.jpg", "Three older people singing from sheet music in a community choir"],
      gardening: ["hac-gardening.jpg", "Two older people digging and planting a raised vegetable bed"],
      tai_chi: ["hac-tai-chi.jpg", "Three older people practising tai chi under a tree in a park"],
      swimming: ["hac-swimming.jpg", "An older man swimming front crawl while an older woman rests at the side of the pool"],
      dancing: ["hac-dancing.jpg", "Two older couples ballroom dancing in a hall decorated with bunting"],
      bowls: ["hac-bowls.jpg", "An older man rolling a bowl on a bowling green while his partner watches"],
      yoga: ["hac-yoga.jpg", "Three older people doing yoga stretches on mats, one holding a chair for balance"],
      cycling: ["hac-cycling.jpg", "An older couple in helmets cycling along a canal towpath"],
      volunteering: ["hac-volunteering.jpg", "Two older volunteers in aprons sorting food and book donations"],
      strength_class: ["hac-strength-class.jpg", "Three older people in an exercise class: one squatting over a chair, one lifting hand weights, one seated pulling an exercise band"],
      walking_football: ["hac-walking-football.jpg", "Three older people playing walking football on a grass pitch"],
      // Only offered to the AI once the file is in public/images (the server
      // checks at start-up), so a missing picture never shows as broken.
      walking_group: ["hac-walking-group.jpg", "A group of older people out walking together in the countryside"],
    },

    // key: [title, one-line description with no numbers in it]
    // The drawings themselves are in index.html, under EXERCISE_DRAWINGS.
    DRAWINGS: {
      sit_to_stand: ["Sit to stand", "Stand up from a sturdy chair, then sit back down slowly."],
      heel_raise: ["Heel raises", "Hold the worktop and rise onto your toes."],
    },

    // UK Chief Medical Officers' guidelines, and the lower end of the
    // 7 to 9 hours most adults need.
    TARGETS: {
      activity_minutes_per_week: 150,
      strength_days_per_week: 2,
      sleep_hours_per_night: 7,
    },
  };

  if (typeof module !== "undefined" && module.exports) module.exports = LIBRARY;
  else root.HAC_LIBRARY = LIBRARY;
})(typeof window !== "undefined" ? window : this);
