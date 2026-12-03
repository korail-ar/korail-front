import type { StationMapProps } from '@/components/StationMap/StationMap';
import StationMap3D from '@/components/StationMap3D/StationMap3D';
import cn from '@/lib/cn';
import type { NavigationRoute } from '@/lib/station/navigation';

interface JourneyMapProps extends StationMapProps {
  navigation?: NavigationRoute | null;
}

/** Show the selected route on the same 3D map used on the home screen. */
export default function JourneyMap({ navigation, ...mapProps }: JourneyMapProps) {
  const { overlay, fill, className, start } = mapProps;
  return (
    <div className={cn('relative', fill && 'h-[64dvh] min-h-[480px] max-h-[680px] shrink-0', className)}>
      <StationMap3D className="absolute inset-0" route={navigation} start={start} />
      {overlay}
    </div>
  );
}
