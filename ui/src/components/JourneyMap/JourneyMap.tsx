import { useCallback, useEffect, useRef } from 'react';

import type { StationMapProps } from '@/components/StationMap/StationMap';
import cn from '@/lib/cn';
import { toHtml3DRoute } from '@/lib/station/floorCoordinates';
import type { NavigationRoute } from '@/lib/station/navigation';

interface JourneyMapProps extends StationMapProps {
  navigation?: NavigationRoute | null;
}

const HTML_MAP = '/대전역_3D_지도_길찾기.html?embedded=1&v=7';

function Html3DMap({ navigation, mapProps }: {
  navigation?: NavigationRoute | null;
  mapProps: StationMapProps;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const sendRoute = useCallback(() => {
    const { start, destination } = mapProps;
    const route = navigation && start && destination
      ? toHtml3DRoute(navigation, start.label, destination.label) : null;
    frame.current?.contentWindow?.postMessage({ type: 'korail:route', route }, window.location.origin);
  }, [navigation, mapProps]);
  useEffect(sendRoute, [sendRoute]);
  return <iframe ref={frame} title="대전역 3D 경로 지도" src={HTML_MAP}
    onLoad={sendRoute} className="absolute inset-0 size-full border-0" />;
}

/** 경로 확인 화면에서만 전체 여정을 보여주는 3D 미리보기. */
export default function JourneyMap({ navigation, ...mapProps }: JourneyMapProps) {
  const { overlay, fill, className } = mapProps;
  return (
    <div className={cn('relative', fill && 'h-[64dvh] min-h-[480px] max-h-[680px] shrink-0', className)}>
      <Html3DMap navigation={navigation} mapProps={mapProps} />
      {overlay}
    </div>
  );
}
