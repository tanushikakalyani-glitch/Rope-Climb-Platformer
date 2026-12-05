// Stores level layout data for Rope Climb – Platformer G0537.
// Each level defines a name, timeLimit, spawn point, platforms, hazards, collectibles, and goal.

const LEVELS = [
    {
        name: "Guided Rope Climb",
        timeLimit: 90,
        ropeLimit: null,
        tutorial: true,
        spawn: { x: 25, y: 260 },
        platforms: [
            { x: 90, y: 305, width: 140, height: 15 },
            { x: 235, y: 190, width: 155, height: 15 },
            { x: 398, y: 95, width: 172, height: 15 }
        ],
        hazards: [
            { x: 265, y: 354, width: 85, height: 16, type: "spikes" }
        ],
        collectibles: [
            { x: 140, y: 281, width: 16, height: 16, points: 25 },
            { x: 295, y: 166, width: 16, height: 16, points: 25 },
            { x: 355, y: 166, width: 16, height: 16, points: 25 },
            { x: 455, y: 71, width: 16, height: 16, points: 25 }
        ],
        goal: { x: 522, y: 47, width: 32, height: 48 }
    },
    {
        name: "Cliff Ascent",
        timeLimit: 75,
        ropeLimit: 3,
        tutorial: false,
        spawn: { x: 25, y: 310 },
        platforms: [
            { x: 75, y: 295, width: 120, height: 15 },
            { x: 50, y: 165, width: 135, height: 15 },
            { x: 255, y: 220, width: 135, height: 15 },
            { x: 400, y: 185, width: 155, height: 15 },
            { x: 420, y: 90, width: 180, height: 15 }
        ],
        switches: [
            { id: "gate1", x: 95, y: 155, width: 26, height: 10, color: "#3a86ff" },
            { id: "gate2", x: 515, y: 175, width: 26, height: 10, color: "#06d6a0" }
        ],
        gates: [
            { id: "gate1", x: 470, y: 34, width: 14, height: 56, color: "#3a86ff" },
            { id: "gate2", x: 510, y: 34, width: 14, height: 56, color: "#06d6a0" }
        ],
        hazards: [
            { x: 180, y: 354, width: 110, height: 16, type: "spikes" },
            { x: 375, y: 354, width: 120, height: 16, type: "spikes" }
        ],
        collectibles: [
            { x: 125, y: 271, width: 16, height: 16, points: 25 },
            { x: 135, y: 141, width: 16, height: 16, points: 25 },
            { x: 315, y: 196, width: 16, height: 16, points: 25 },
            { x: 470, y: 161, width: 16, height: 16, points: 25 }
        ],
        goal: { x: 552, y: 42, width: 32, height: 48 }
    }
];

console.log("level.js loaded:", LEVELS.length, "levels");
