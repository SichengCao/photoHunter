// NEXT_PUBLIC_* values are inlined at build time only when referenced literally.
const blank = (v: string | undefined) => (v && v.trim() !== "" ? v.trim() : undefined);

export const publicEnv = {
  supabaseUrl: blank(process.env.NEXT_PUBLIC_SUPABASE_URL),
  supabaseKey: blank(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  googleMapsBrowserKey: blank(process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY),
  // DEMO_MAP_ID works for development; create a real map ID before launch.
  googleMapId: blank(process.env.NEXT_PUBLIC_GOOGLE_MAP_ID) ?? "DEMO_MAP_ID",
};
