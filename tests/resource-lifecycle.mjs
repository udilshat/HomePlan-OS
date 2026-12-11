const cleanupErrorsByCause = new WeakMap();
const cleanupErrorsByPrimitiveCause = new Map();

export function cleanupErrorsFor(error) {
  if (error && (typeof error === 'object' || typeof error === 'function')) return cleanupErrorsByCause.get(error) || [];
  return cleanupErrorsByPrimitiveCause.get(error) || [];
}

export async function withPersistentProfile({ createProfile, launchContext, removeProfile }, run) {
  let profile;
  let primaryError;
  let hasPrimaryError = false;
  const contexts = new Set();

  try {
    profile = await createProfile();
    const launch = async (...args) => {
      const context = await launchContext(profile, ...args);
      contexts.add(context);
      return context;
    };
    const close = async context => {
      if (!contexts.has(context)) return;
      await context.close();
      contexts.delete(context);
    };
    return await run({ profile, launch, close });
  } catch (error) {
    primaryError = error;
    hasPrimaryError = true;
    throw error;
  } finally {
    const cleanupErrors = [];
    for (const context of [...contexts].reverse()) {
      try {
        await context.close();
        contexts.delete(context);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (profile !== undefined) {
      try {
        await removeProfile(profile);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (cleanupErrors.length) {
      if (hasPrimaryError) {
        if (primaryError && (typeof primaryError === 'object' || typeof primaryError === 'function')) {
          cleanupErrorsByCause.set(primaryError, cleanupErrors);
          try {
            Object.defineProperty(primaryError, 'cleanupErrors', { configurable: true, value: cleanupErrors });
          } catch {
            // Keep the original test error; cleanup details remain available through cleanupErrorsFor().
          }
        } else {
          cleanupErrorsByPrimitiveCause.set(primaryError, cleanupErrors);
        }
      } else {
        throw new AggregateError(cleanupErrors, 'Persistent browser profile cleanup failed');
      }
    }
  }
}
