import { describe, expect, it } from 'vitest';

import { STATION } from './data';
import { normalize, searchPlaces, searchPlatforms } from './search';

const names = (query: string) => searchPlaces(query).map((place) => place.name);

describe('normalize', () => {
  it('띄어쓰기·기호·대소문자를 없앤다', () => {
    expect(normalize('매표·안내 창구')).toBe('매표안내창구');
    expect(normalize('KR스타트업 라운지(공단)')).toBe('kr스타트업라운지공단');
  });
});

describe('searchPlaces', () => {
  it('빈 검색어는 결과가 없다', () => {
    expect(searchPlaces('   ')).toEqual([]);
  });

  it('이름이 정확히 같으면 맨 위에 둔다', () => {
    expect(names('대전역약국')[0]).toBe('대전역약국');
  });

  it('별칭으로도 찾는다', () => {
    expect(names('약국')).toContain('대전역약국');
    expect(names('지하철')).toContain('서광장·지하철 방향 (4번 출구)');
    expect(names('지하철')).toContain('서광장·지하철 방향 (4번 출구)');
    expect(names('1번 출구')).not.toContain('서광장·지하철 방향 (4번 출구)');
    expect(names('1번 출구')).toContain('동광장 방향 (1번 출구)');
  });

  it('띄어쓰기가 달라도 찾는다', () => {
    expect(names('대전역 약국')).toContain('대전역약국');
  });

  it('초성만 입력해도 찾는다', () => {
    expect(names('ㅁㅍㅅ')).toContain('매표소');
  });

  it('지도 이름으로 바꾼 시설은 원래 이름으로도 찾는다', () => {
    expect(names('승강장 연결통로(지도 상단)')).toContain('11–12번 홈');
    expect(names('엘리베이터(2번 출구·동광장)')).toContain('승강기 A (1층↔3층)');
    expect(names('에스컬레이터 (3·4층)')).toContain('에스컬레이터 (3층↔4층)');
  });

  it('1·2·4층 시설명도 찾는다', () => {
    expect(names('섬섬옥수')).toContain('섬섬옥수');
    expect(names('성심당')).toContain('성심당 대전역점');
    expect(names('틈새라면')).toContain('틈새라면');
  });

  it('층 이름만 입력하거나 시설명 앞에 층을 붙여도 해당 층에서 찾는다', () => {
    ['1F', '2F', '4F'].forEach((floor) => {
      const result = searchPlaces(`${floor[0]}층`);
      expect(result).toHaveLength(STATION.places.filter((place) => place.floor === floor).length);
      expect(result.every((place) => place.floor === floor)).toBe(true);
    });
    expect(searchPlaces('4층 틈새라면').map((place) => place.name)).toContain('틈새라면');
    expect(searchPlaces('2F 성심당').map((place) => place.name)).toContain('성심당 대전역점');
  });
});

describe('searchPlatforms', () => {
  it('타는 곳 번호를 정확한 승강장 연결통로에 연결하고 미운행 번호는 제외한다', () => {
    expect(searchPlatforms('11번 타는 곳')).toMatchObject([{ number: 11, placeId: 8 }]);
    expect(searchPlatforms('10')).toMatchObject([{ number: 10, placeId: 18 }]);
    expect(searchPlatforms('1')).toEqual([]);
    expect(searchPlatforms('11-12')).toEqual([]);
  });
});
