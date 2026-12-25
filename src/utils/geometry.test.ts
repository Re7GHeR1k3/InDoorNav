import { describe, expect, it } from 'vitest';
import {
    calculateAzimuthDeg,
    calculateDistanceMeters,
    getPixelDistance,
} from './geometry';

describe('geometry utilities', () => {
    it('UT-W01: getPixelDistance computes exact Euclidean distance and zero for identical points', () => {
        expect(getPixelDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
        expect(getPixelDistance({ x: 12, y: 34 }, { x: 12, y: 34 })).toBe(0);
    });

    it('UT-W02: calculateDistanceMeters converts pixels to meters rounded to 2 decimal places', () => {
        expect(calculateDistanceMeters({ x: 0, y: 0 }, { x: 100, y: 0 }, 40)).toBe(2.5);
        expect(calculateDistanceMeters({ x: 0, y: 0 }, { x: 10, y: 0 }, 3)).toBe(3.33);
    });

    it('UT-W03: calculateDistanceMeters returns 0 when pxPerMeter is 0 or negative', () => {
        expect(calculateDistanceMeters({ x: 0, y: 0 }, { x: 100, y: 0 }, 0)).toBe(0);
        expect(calculateDistanceMeters({ x: 0, y: 0 }, { x: 100, y: 0 }, -10)).toBe(0);
    });

    it('UT-W04: calculateAzimuthDeg handles cardinal directions with inverted browser Y axis', () => {
        const origin = { x: 100, y: 100 };

        expect(calculateAzimuthDeg(origin, { x: 100, y: 0 })).toBe(0);     // Up (North)
        expect(calculateAzimuthDeg(origin, { x: 200, y: 100 })).toBe(90);  // Right (East)
        expect(calculateAzimuthDeg(origin, { x: 100, y: 200 })).toBe(180); // Down (South)
        expect(calculateAzimuthDeg(origin, { x: 0, y: 100 })).toBe(270);   // Left (West)
    });

    it('UT-W05: calculateAzimuthDeg applies positive, negative, and < -360 northOffsetDeg values', () => {
        const origin = { x: 0, y: 0 };

        expect(calculateAzimuthDeg(origin, { x: 100, y: 0 }, 45)).toBe(135);
        expect(calculateAzimuthDeg(origin, { x: 0, y: -100 }, -90)).toBe(270);
        expect(calculateAzimuthDeg(origin, { x: 0, y: -100 }, -400)).toBe(320);
        expect(calculateAzimuthDeg(origin, { x: 100, y: 0 }, -450)).toBe(0);
    });

    it('UT-W06: calculateAzimuthDeg normalizes ~359.7° rounding boundary to 0° instead of 360°', () => {
        // atan2(-1, 200) ≈ -0.2865° -> canvas angle ≈ 359.7135° -> rounds to 360 -> % 360 === 0
        const azimuth = calculateAzimuthDeg({ x: 0, y: 0 }, { x: -1, y: -200 });

        expect(azimuth).toBe(0);
        expect(azimuth).not.toBe(360);
    });
});