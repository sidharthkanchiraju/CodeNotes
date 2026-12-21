// Lets sidebar content tell the shell that the user picked something, so an
// overlaying sidebar (narrow windows) can get out of the way.

import { createContext } from 'react';

export const SidebarContext = createContext(null); // { onNavigate() } inside <AppShell>
