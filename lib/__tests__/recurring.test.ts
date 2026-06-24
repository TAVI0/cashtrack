// Mock the DB module so importing recurringRepo never loads expo-sqlite.
jest.mock('../db', () => ({ getDb: jest.fn() }));

import { clampDay, nextReminderDate } from '../recurringRepo';

describe('clampDay', () => {
  it('clamps into the 1..31 range', () => {
    expect(clampDay(0)).toBe(1);
    expect(clampDay(99)).toBe(31);
    expect(clampDay(15)).toBe(15);
    expect(clampDay(NaN)).toBe(1);
  });
});

describe('nextReminderDate', () => {
  it('uses this month when the day/time is still ahead', () => {
    const from = new Date(2026, 5, 10, 8, 0, 0); // 10 jun 2026, 08:00
    const d = nextReminderDate(15, from);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(5); // junio
    expect(d.getDate()).toBe(15);
    expect(d.getHours()).toBe(10);
  });

  it('rolls to next month when the day already passed', () => {
    const from = new Date(2026, 5, 20, 12, 0, 0); // 20 jun
    const d = nextReminderDate(15, from);
    expect(d.getMonth()).toBe(6); // julio
    expect(d.getDate()).toBe(15);
  });

  it('rolls to next month when it is the same day but the hour passed', () => {
    const from = new Date(2026, 5, 15, 11, 0, 0); // 15 jun 11:00 (después de las 10)
    const d = nextReminderDate(15, from);
    expect(d.getMonth()).toBe(6);
  });

  it('clamps day 31 to the last day of a short month', () => {
    const from = new Date(2026, 1, 5, 8, 0, 0); // 5 feb 2026 (28 días)
    const d = nextReminderDate(31, from);
    expect(d.getMonth()).toBe(1); // febrero
    expect(d.getDate()).toBe(28);
  });
});
