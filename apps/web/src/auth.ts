declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: { client_id: string; callback: (response: { credential: string }) => void; auto_select?: boolean }) => void;
          prompt: () => void;
        };
      };
    };
  }
}

export const signInWithGoogle = (): Promise<string> => new Promise((resolve, reject) => {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  if (!clientId) {
    reject(new Error("Falta VITE_GOOGLE_CLIENT_ID para configurar Google Identity Services."));
    return;
  }
  if (!window.google) {
    reject(new Error("Google Identity Services todavía no está disponible."));
    return;
  }
  window.google.accounts.id.initialize({
    client_id: clientId,
    callback: ({ credential }) => resolve(credential)
  });
  window.google.accounts.id.prompt();
});
