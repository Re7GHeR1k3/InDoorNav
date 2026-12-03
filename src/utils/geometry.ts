export interface Point {
    x: number;
    y: number;
}

export function getPixelDistance(p1: Point, p2: Point): number {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    return Math.hypot(dx, dy);
}

export function calculateDistanceMeters(
    p1: Point,
    p2: Point,
    pxPerMeter: number
): number {
    if (pxPerMeter <= 0) return 0;
    const pxDist = getPixelDistance(p1, p2);
    return Number((pxDist / pxPerMeter).toFixed(2));
}

export function calculateAzimuthDeg(
    p1: Point,
    p2: Point,
    northOffsetDeg: number = 0
): number {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;

    const rawAngle = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const normalizedCanvasAngle = (rawAngle + 360) % 360;

    return (
        Math.round((((normalizedCanvasAngle + northOffsetDeg) % 360) + 360) % 360) %
        360
    );
}