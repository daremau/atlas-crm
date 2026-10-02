// Declares the public variables as named properties so they can be read with dot access
// (`process.env.NEXT_PUBLIC_X`), which is the form Next.js inlines into the client bundle.
declare namespace NodeJS {
  interface ProcessEnv {
    readonly NEXT_PUBLIC_SUPABASE_URL?: string;
    readonly NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
    readonly NEXT_PUBLIC_API_URL?: string;
  }
}
