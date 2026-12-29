import { calculateSmsSegments } from './sms-segment.util';

describe('calculateSmsSegments', () => {
  it('counts single and multipart GSM-7 messages accurately', () => {
    expect(calculateSmsSegments('')).toEqual({
      encoding: 'GSM-7',
      length: 0,
      segments: 1,
      remaining: 160,
      limitPerSegment: 160,
    });
    expect(calculateSmsSegments('Hello world!').segments).toBe(1);
    expect(calculateSmsSegments('A'.repeat(160)).segments).toBe(1);
    expect(calculateSmsSegments('A'.repeat(161)).segments).toBe(2);
    expect(calculateSmsSegments('€').length).toBe(2);
  });

  it('switches to Unicode limits for emoji or regional scripts', () => {
    const emoji = calculateSmsSegments('Hi 😊');
    expect(emoji.encoding).toBe('Unicode');
    expect(emoji.segments).toBe(1);
    expect(emoji.limitPerSegment).toBe(70);

    const longUnicode = calculateSmsSegments('नमस्ते '.repeat(12));
    expect(longUnicode.encoding).toBe('Unicode');
    expect(longUnicode.segments).toBe(2);
    expect(longUnicode.limitPerSegment).toBe(67);
  });
});
