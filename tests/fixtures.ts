import type { InterpretOutput, PlanOutput } from "@/modules/task/spec";

export const LUCKY_REQUEST =
  "I need an 8-second vertical video outside Lucky Apartments in Madison, WI. Start with a wide shot showing the building, slowly move the camera forward toward the entrance, then pan left to show the surrounding street.";

export const interpretFixture = (): InterpretOutput => ({
  locationQuery: "Lucky Apartments, Madison, WI",
  locationIsSpecific: true,
  spec: {
    title: "Lucky Apartments entrance push-in",
    summary: "An 8-second vertical clip: wide on the building, push toward the entrance, then pan left to the street.",
    deliverable: {
      orientation: "vertical",
      totalDurationSec: 8,
      resolution: "any",
      frameRate: "any",
      colorProfile: "standard",
    },
    timeOfDay: "daytime",
    subjects: ["Building facade", "Entrance", "Street"],
    mustHave: ["Building entrance clearly visible"],
    avoid: [],
    equipment: "gimbal",
    difficulty: "T2",
    difficultyReason: "Push and pan need a gimbal to stay smooth.",
    sequence: [
      { description: "Stable wide shot of the whole building", movementType: "static" },
      { description: "Slow push toward the entrance", movementType: "push" },
      { description: "Pan left to the surrounding street", movementType: "pan" },
    ],
  },
  ambiguities: [],
});

export const planFixture = (): PlanOutput => ({
  shots: [
    {
      id: "s1",
      stage: 0,
      continuesPrevious: false,
      name: "Wide establishing",
      purpose: "Show the whole building",
      durationSec: 3,
      lens: "ultra",
      movement: { type: "static", direction: "none", speed: "slow", startFraming: "wide", endFraming: "wide" },
      camera: {
        placementNote: "From the shooting position, face the entrance",
        distanceToSubjectM: 40,
        heightM: 1.5,
      },
      subjects: ["Building facade"],
      instructions: ["Hold the phone vertically and stay still for 3 seconds"],
      acceptance: [{ text: "Whole facade in frame", category: "buyer_explicit" }],
    },
    {
      id: "s2",
      stage: 1,
      continuesPrevious: true,
      name: "Push to entrance",
      purpose: "Draw attention to the entrance",
      durationSec: 3,
      lens: "ultra",
      movement: { type: "push", direction: "forward", speed: "slow", startFraming: "wide", endFraming: "medium" },
      camera: {
        placementNote: "Walk slowly toward the entrance",
        distanceToSubjectM: null,
        heightM: null,
      },
      subjects: ["Entrance"],
      instructions: ["Walk forward slowly with the gimbal"],
      acceptance: [{ text: "Entrance grows in frame", category: "buyer_explicit" }],
    },
    {
      id: "s3",
      stage: 2,
      continuesPrevious: true,
      name: "Pan to street",
      purpose: "Show the surroundings",
      durationSec: 2,
      lens: "main",
      movement: { type: "pan", direction: "left", speed: "medium", startFraming: "medium", endFraming: "medium" },
      camera: { placementNote: "Stay at the entrance", distanceToSubjectM: null, heightM: null },
      subjects: ["Street"],
      instructions: ["Rotate left smoothly"],
      acceptance: [{ text: "Street visible at the end", category: "ai_recommended" }],
    },
  ],
  planNotes: [],
});
