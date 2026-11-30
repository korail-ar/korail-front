import { notFound } from 'next/navigation';

import FloorEditor from './FloorEditor';

export default function FloorEditorPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <FloorEditor />;
}
