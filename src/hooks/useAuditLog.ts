'use client';
import { useCallback } from 'react';
import type { AuditLog } from '@/types';
import { useUserData } from './useUserData';

export function useAuditLog() {
  const { utilisateurCourant } = useUserData();
  const addLog = useCallback(
    async (
      entry: Omit<AuditLog, 'id' | 'date' | 'userId' | 'userName'> & {
        date?: Date;
        userId?: string;
        userName?: string;
      },
    ) => {
      try {
        const userId = entry.userId ?? utilisateurCourant?.id;
        const userName =
          entry.userName ??
          (utilisateurCourant
            ? `${utilisateurCourant.prenom} ${utilisateurCourant.nom}`
            : undefined);

        const response = await fetch('/api/logs', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            module: entry.module,
            action: entry.action,
            userId,
            userName,
            targetType: entry.targetType,
            targetId: entry.targetId,
            message: entry.message,
            details: entry.details,
          }),
        });

        if (!response.ok) {
          throw new Error('Erreur lors de la création du log');
        }

        const newLog = await response.json();

        // Convertir la date ISO en objet Date
        const logFormatted = {
          ...newLog,
          date: new Date(newLog.date),
        };

        return logFormatted;
      } catch (err) {
        console.error('Échec de l’enregistrement de l’activité', err);
        return null;
      }
    },
    [utilisateurCourant],
  );
  return { addLog };
}
