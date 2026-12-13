import { useCallback, useEffect, useRef, useState } from 'react';

import FloorDropdown from '@/components/MapControl/FloorDropdown';
import type { StationMapProps } from '@/components/StationMap/StationMap';
import cn from '@/lib/cn';
import { MAP_FLOORS } from '@/lib/station/data';
import { toHtml3DRoute } from '@/lib/station/floorCoordinates';
import type { NavigationRoute } from '@/lib/station/navigation';

interface JourneyMapProps extends StationMapProps {
  navigation?: NavigationRoute | null;
  mode?: 'normal' | 'accessible';
  selectedFloor?: string;
}

/** Show the selected route on the same 3D scene used on the home screen. */
export default function JourneyMap({ navigation, mode = 'normal', selectedFloor, ...mapProps }: JourneyMapProps) {
  const { overlay, fill, className, start, destination, showFloorControl = true } = mapProps;
  const frame = useRef<HTMLIFrameElement>(null);
  const [floor, setFloor] = useState('all');
  const changeFloor = (value: string) => {
    setFloor(value);
    frame.current?.contentWindow?.postMessage({ type: 'korail:focus-floor', floor: value }, window.location.origin);
  };
  const sendRoute = useCallback(() => {
    const route = navigation && start && destination
      ? toHtml3DRoute(navigation, start.label, destination.label) : null;
    frame.current?.contentWindow?.postMessage({ type: 'korail:route', route, mode }, window.location.origin);
  }, [navigation, start, destination, mode]);

  useEffect(sendRoute, [sendRoute]);
  useEffect(() => {
    if (selectedFloor !== undefined) {
      frame.current?.contentWindow?.postMessage(
        { type: 'korail:focus-floor', floor: selectedFloor }, window.location.origin,
      );
    }
  }, [selectedFloor]);

  return (
    <div className={cn('relative', fill && 'min-h-40 flex-1 basis-0', className)}>
      <iframe
        ref={frame}
        title="대전역 3D 경로 지도"
        src="/last_map/대전역_3D.html?embedded=1&browse=1"
        onLoad={() => {
          sendRoute();
          if (selectedFloor !== undefined) {
            frame.current?.contentWindow?.postMessage(
              { type: 'korail:focus-floor', floor: selectedFloor }, window.location.origin,
            );
          }
        }}
        className="absolute inset-0 size-full border-0"
      />
      {showFloorControl && (
        <FloorDropdown floors={['all', ...MAP_FLOORS]} value={floor} onChange={changeFloor}
          intro accessible={mode === 'accessible'} className="absolute top-2 right-3 z-20" />
      )}
      {overlay}
    </div>
  );
}

