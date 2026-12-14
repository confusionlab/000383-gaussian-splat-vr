import { PalmScene } from './palm-scene.js';
import { PortalScene, portalContact } from './portal-scene.js';

export const COMBINED_SCENE_ID = 'palm-combined';

// One owner of world translation at a time; particle forces remain available
// to free hands while a supporting hand is reserved for its gesture.
export class CombinedScene {
  constructor(palm = new PalmScene(), portal = new PortalScene()) {
    this.palm = palm; this.portal = portal; this.reset();
  }
  reset() {
    this.palm.reset(); this.portal.reset();
    this.revision = (this.revision || 0) + 1;
    this.reservedHands = new Set(); this.releasedHand = null;
    this.exitFlight = false;
  }
  get portalActive() { return this.portal.locked; }
  get portalState() { return this.portalActive ? this.portal : null; }
  worldOffset(root) { return this.portalActive ? this.portal.worldOffset(root) : this.palm.offset.clone(); }
  stage(root) {
    return this.portalActive ? this.portal.origin.clone().setY(0)
      : (this.palm.mode === 'supported' ? this.palm.anchor.clone() : root.clone().add(this.palm.offset)).setY(0);
  }
  canApplyForce(handId) {
    return !this.portalActive && !this.reservedHands.has(handId)
      && !(handId === this.releasedHand && this.palm.clock < this.palm.releaseUntil);
  }
  preview() { this.portal.preview(); }
  update(args) {
    const { root, palms = [] } = args;
    const p = this.palm, portal = this.portal;
    this.reservedHands.clear();
    if (this.portalActive) {
      const transfers = portal.transfers;
      portal.update(args);
      if (portal.transfers !== transfers) {
        // Resume the same airborne dancer at the exit, retaining its launch.
        const tosses = p.tosses;
        p.reset(); p.tosses = tosses;
        p.offset.copy(portal.offset).setY(portal.flightHeight);
        p.height = portal.flightHeight; p.velocity = portal.flightVelocity;
        p.mode = p.height > 0 ? 'flight' : 'floor'; p.lastRoot = root.clone();
        p.rangeActive = portal.rangeActive; p.landingRange = { ...portal.landingRange };
        p.releaseUntil = .35; this.releasedHand = null; this.revision++;
        this.exitFlight = true;
      }
      return this;
    }
    const support = p.support, tosses = p.tosses;
    p.update({ ...args, flightParameters: this.exitFlight ? portal.parameters : undefined });
    if (p.mode !== 'flight' || p.tosses !== tosses) this.exitFlight = false;
    if (p.mode === 'supported') this.reservedHands.add(p.support);
    if (p.tosses !== tosses) this.releasedHand = support;

    // Probe head contact at the current lifted/thrown position without running
    // a second flight integrator. Once locked, Portal owns the whole transfer.
    portal.offset.copy(p.offset).setY(0);
    portal.flightHeight = p.height; portal.flightVelocity = p.velocity;
    portal.rangeActive = false; portal.lastRoot = root.clone();
    portal.update({ ...args, externalFlight: true, looped: false });
    if (this.portalActive) this.revision++;
    else for (const hand of palms) {
      if (portalContact(hand, portal.origin, portal.height + portal.flightHeight, portal.parameters).contact)
        this.reservedHands.add(hand.id);
    }
    return this;
  }
  getState() {
    const active = this.portalActive ? this.portal : this.palm;
    return { ...active.getState(), combined: true,
      interaction: this.portalActive ? 'portal' : this.palm.mode === 'supported' ? 'lift'
        : this.palm.mode === 'flight' ? 'flight' : 'force',
      tosses: this.palm.tosses, transfers: this.portal.transfers,
      palm: this.palm.getState(), portal: this.portal.getState() };
  }
}
