// Where a player's visible parts are, relative to their feet, facing -Z.
// Measured from the nine rigged characters' aim poses (averages; they differ by
// a few centimetres). Used for the fairness rule: a player must show at least
// one WHOLE part: the head, an arm, or a leg.
const limb = (a, b, c) => { const mid = (p, q) => p.map((v, i) => (v + q[i]) / 2); return [a, mid(a, b), b, mid(b, c), c]; };
const head = (base, top) => { const c = base.map((v, i) => (v + top[i]) / 2); return [base, c, top, [c[0] - 0.12, c[1], c[2]], [c[0] + 0.12, c[1], c[2]]]; };
export const PARTS = {
  stand: {
    head: head([0.07, 1.64, -0.06], [0.2, 1.88, -0.2]),
    arm: limb([-0.19, 1.47, -0.17], [-0.14, 1.31, -0.45], [0.02, 1.45, -0.63]), arm2: limb([0.18, 1.48, 0.21], [0.37, 1.28, 0.04], [0.25, 1.4, -0.17]),
    leg: limb([-0.09, 0.91, -0.08], [-0.14, 0.54, -0.24], [-0.16, 0.16, -0.21]), leg2: limb([0.09, 0.91, 0.07], [0.15, 0.5, 0.04], [0.07, 0.16, 0.2]),
  },
  crouch: {
    head: head([0.07, 1.11, -0.15], [0.16, 1.36, -0.3]),
    arm: limb([-0.22, 0.94, -0.15], [-0.16, 0.68, -0.33], [0.04, 0.75, -0.51]), arm2: limb([0.24, 0.97, 0.09], [0.42, 0.71, 0.15], [0.32, 0.73, -0.11]),
    leg: limb([-0.09, 0.42, -0.08], [-0.06, 0.49, -0.48], [-0.13, 0.16, -0.3]), leg2: limb([0.09, 0.4, 0.07], [0.29, 0.14, 0.06], [0.14, 0.25, 0.34]),
  },
  prone: {
    head: head([-0.01, 0.35, -0.69], [-0.04, 0.54, -0.93]),
    arm: limb([-0.22, 0.2, -0.67], [-0.19, 0.14, -0.96], [-0.09, 0.17, -1.2]), arm2: limb([0.22, 0.25, -0.5], [0.38, 0.14, -0.66], [0.15, 0.15, -0.8]),
    leg: limb([-0.11, 0.17, 0.05], [-0.2, 0.14, 0.44], [-0.14, 0.17, 0.81]), leg2: limb([0.12, 0.17, 0.04], [0.37, 0.14, 0.36], [0.42, 0.18, 0.74]),
  },
};
