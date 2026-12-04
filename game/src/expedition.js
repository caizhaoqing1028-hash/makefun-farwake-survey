// The expedition's clock and its stakes: days pass in flight and on every jump, survey data rides
// in the ship's memory until it is uploaded at a relay, and the run ends one of four ways:
// the signal decoded and uploaded (a win), the hull lost, the recall on day 40, or a call for a
// tow when the tanks are dry. Data not uploaded when the run ends is lost.
import { EXPEDITION, RATINGS } from './config.js';

export const OUTCOMES = {
  decoded: { title: 'SIGNAL DECODED', line: 'The Lattice\'s message is home. The cluster will carry your name.', win: true },
  lost: { title: 'KESTREL-9 LOST', line: 'The hull gave way. Only uploaded data survives.', win: false },
  recalled: { title: 'RECALLED ON DAY 40', line: 'Command called the survey home. Only uploaded data counts.', win: false },
  towed: { title: 'ADRIFT: TOWED HOME', line: 'Out of fuel, you called the tow. Only uploaded data counts.', win: false },
};

export function createExpedition() {
  return { day: 0, maxDays: EXPEDITION.maxDays, dataCargo: 0, dataUploaded: 0, scans: 0, route: [], signalDecoded: false, outcome: null, uploads: 0 };
}

/** The day shown on the HUD, counting from 1. */
export function currentDay(expedition) {
  return Math.min(expedition.maxDays, Math.floor(expedition.day) + 1);
}

export function daysLeft(expedition) {
  return Math.max(0, expedition.maxDays - expedition.day);
}

export function advanceTime(expedition, days) {
  expedition.day += days;
}

export function addSurveyData(expedition, value) {
  expedition.dataCargo += value;
  expedition.scans += 1;
}

/** Send the ship's data home: it counts from now on. Returns how much went. */
export function uploadSurveyData(expedition) {
  const amount = expedition.dataCargo;
  expedition.dataUploaded += amount;
  expedition.dataCargo = 0;
  expedition.uploads += 1;
  if (expedition.signalDecoded) expedition.outcome = 'decoded';
  return amount;
}

export function recordRoute(expedition, systemId) {
  expedition.route.push(systemId);
}

/** The outcome if the run has just ended (hull, recall), else null. */
export function checkExpeditionEnd(expedition, ship) {
  if (expedition.outcome) return expedition.outcome;
  if (ship.hull <= 0) expedition.outcome = 'lost';
  else if (expedition.day >= expedition.maxDays) expedition.outcome = 'recalled';
  return expedition.outcome;
}

export function callTow(expedition) {
  expedition.outcome = 'towed';
}

/** The score that stands: uploaded data, plus a bonus for decoding the signal. */
export function finalScore(expedition) {
  const bonus = expedition.outcome === 'decoded' ? Math.round(daysLeft(expedition) * 40) : 0;
  return expedition.dataUploaded + bonus;
}

export function rateExpedition(score) {
  return RATINGS.find((r) => score >= r.min) ?? RATINGS[RATINGS.length - 1];
}
