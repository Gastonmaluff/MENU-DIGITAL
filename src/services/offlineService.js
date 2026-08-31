let offlineSupportPromise;

const waitForActivation = (registration) => {
  const pendingWorker = registration.installing || registration.waiting;
  if (!pendingWorker || pendingWorker.state === 'activated') return Promise.resolve();

  return new Promise((resolve) => {
    const handleStateChange = () => {
      if (['activated', 'redundant'].includes(pendingWorker.state)) {
        pendingWorker.removeEventListener('statechange', handleStateChange);
        resolve();
      }
    };
    pendingWorker.addEventListener('statechange', handleStateChange);
  });
};

export const registerOfflineSupport = () => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return Promise.resolve();
  if (offlineSupportPromise) return offlineSupportPromise;

  const scope = import.meta.env.BASE_URL;
  offlineSupportPromise = navigator.serviceWorker
    .register(`${scope}sw.js`, { scope })
    .then(async (registration) => {
      await waitForActivation(registration);
      return navigator.serviceWorker.ready;
    })
    .catch((error) => {
      console.warn('No se pudo activar el modo offline.', error);
    });

  return offlineSupportPromise;
};
