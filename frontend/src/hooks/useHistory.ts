import { useEffect } from 'react';
import { useStore } from '../store';
import { getHistory } from '../api/client';

export function useHistory() {
  const { setConversations } = useStore();

  useEffect(() => {
    getHistory()
      .then((convs) => setConversations(convs ?? []))
      .catch(() => setConversations([]));
  }, []);
}
