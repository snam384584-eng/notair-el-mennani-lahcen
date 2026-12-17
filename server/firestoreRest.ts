import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const PROJECT_ID = firebaseConfig.projectId;
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: FirestoreValue): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeDocument<T = Record<string, unknown>>(doc: {
  name: string;
  fields?: Record<string, FirestoreValue>;
}): T & { id: string } {
  const id = doc.name.split('/').pop() || '';
  const data: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    data[k] = fromFirestoreValue(v);
  }
  return data as T & { id: string };
}

export async function firestoreGet(
  docPath: string,
  idToken: string
): Promise<(Record<string, unknown> & { id: string }) | null> {
  const res = await fetch(`${BASE_URL}/${docPath}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore GET ${docPath} failed (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as {
    name: string;
    fields?: Record<string, FirestoreValue>;
  };
  return decodeDocument(json);
}

export async function firestoreList(
  collectionPath: string,
  idToken: string,
  pageSize = 100
): Promise<Array<Record<string, unknown> & { id: string }>> {
  const res = await fetch(`${BASE_URL}/${collectionPath}?pageSize=${pageSize}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore LIST ${collectionPath} failed (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as {
    documents?: Array<{ name: string; fields?: Record<string, FirestoreValue> }>;
  };
  return (json.documents || []).map((d) => decodeDocument(d));
}

export async function firestoreCommitSet(
  docPath: string,
  data: Record<string, unknown>,
  serverTimestampFields: string[],
  idToken: string
): Promise<void> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && !serverTimestampFields.includes(k)) {
      fields[k] = toFirestoreValue(v);
    }
  }

  const fullDocName = `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${docPath}`;
  const writes: Array<Record<string, unknown>> = [
    {
      update: {
        name: fullDocName,
        fields,
      },
      ...(serverTimestampFields.length > 0
        ? {
            updateTransforms: serverTimestampFields.map((fieldPath) => ({
              fieldPath,
              setToServerValue: 'REQUEST_TIME',
            })),
          }
        : {}),
    },
  ];

  const res = await fetch(`${BASE_URL}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore COMMIT ${docPath} failed (${res.status}): ${errText}`);
  }
}
