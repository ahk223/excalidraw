const ALLOWED_PREFIXES = ["files/rooms/", "files/shareLinks/"];
const UPSTREAM_TIMEOUT_MS = 15000;

const isFirebaseStorageBucket = (bucket) => {
  return (
    /^[a-z0-9][a-z0-9._-]*[a-z0-9]$/i.test(bucket) &&
    (bucket.endsWith(".appspot.com") || bucket.endsWith(".firebasestorage.app"))
  );
};

const getConfiguredBucket = () => {
  const config = process.env.VITE_APP_FIREBASE_CONFIG;

  if (!config) {
    return null;
  }

  try {
    const storageBucket = JSON.parse(config).storageBucket;

    return isFirebaseStorageBucket(storageBucket) ? storageBucket : null;
  } catch {
    return null;
  }
};

const isAllowedBucket = (bucket, configuredBucket) => {
  if (!bucket || !configuredBucket) {
    return false;
  }

  return bucket === configuredBucket;
};

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).send("Method Not Allowed");
    return;
  }

  const configuredBucket = getConfiguredBucket();
  const requestUrl = new URL(req.url, `https://${req.headers.host}`);
  const bucket = requestUrl.searchParams.get("bucket");
  const objectPath = requestUrl.searchParams.get("path");

  if (!isAllowedBucket(bucket, configuredBucket) || !objectPath) {
    res.status(400).send("Invalid Firebase storage request");
    return;
  }

  if (!ALLOWED_PREFIXES.some((prefix) => objectPath.startsWith(prefix))) {
    res.status(400).send("Firebase storage path is not allowed");
    return;
  }

  const storageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(
    objectPath,
  )}?alt=media`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(storageUrl, { signal: controller.signal });
    const body = Buffer.from(await response.arrayBuffer());

    res.status(response.status);
    res.setHeader(
      "Content-Type",
      response.headers.get("content-type") || "application/octet-stream",
    );
    if (response.ok) {
      res.setHeader("Cache-Control", "public, max-age=31536000");
    }

    res.send(body);
  } catch (error) {
    if (error?.name === "AbortError") {
      res.status(504).send("Firebase storage upstream timed out");
      return;
    }

    console.error(error);
    res.status(502).send("Unable to load Firebase storage object");
  } finally {
    clearTimeout(timeoutId);
  }
};
