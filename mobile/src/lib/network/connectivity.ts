import { create } from 'zustand';

export const useConnectivity = create<{ connected: boolean | undefined }>(() => ({ connected: undefined }));
