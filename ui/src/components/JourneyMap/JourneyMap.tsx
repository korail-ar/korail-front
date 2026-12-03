import { useCallback, useEffect, useRef } from 'react';

import type { StationMapProps } from '@/components/StationMap/StationMap';
import cn from '@/lib/cn';
import { routeFloorPolylines } from '@/lib/station/floorCoordinates';
import type { NavigationRoute } from '@/lib/station/navigation';

interface JourneyMapProps extends StationMapProps {
  navigation?: NavigationRoute | null;
}

/** Show the selected route on the same 3D scene used on the home screen. */
export default function JourneyMap({ navigation, ...mapProps }: JourneyMapProps) {
  const { overlay, fill, className } = mapProps;
  const frame = useRef<HTMLIFrameElement>(null);
  const sendRoute = useCallback(() => {
    const path = routeFloorPolylines(navigation).flatMap(({ floor, stationPoints }) =>
      stationPoints.map(([x, y]) => ({ f: floor, x, y })));
    frame.current?.contentWindow?.postMessage({ type: 'korail:route', path }, window.location.origin);
  }, [navigation]);

  useEffect(sendRoute, [sendRoute]);

  return (
    <div className={cn('relative', fill && 'h-[64dvh] min-h-[480px] max-h-[680px] shrink-0', className)}>
      <iframe
        ref={frame}
        title="대전역 3D 경로 지도"
        src="/3d-reference.html?homeEmbed=1"
        onLoad={sendRoute}
        className="absolute inset-0 size-full border-0"
      />
      {overlay}
    </div>
  );
}
