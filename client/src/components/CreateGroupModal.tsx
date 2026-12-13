import React, { useState } from 'react';
import { Users, X, Check } from 'lucide-react';
import { type UserSession } from './ChatPanel';

interface CreateGroupModalProps {
  contacts: UserSession[];
  onCreate: (roomName: string, selectedIds: string[]) => void;
  onClose: () => void;
}

export function CreateGroupModal({ contacts, onCreate, onClose }: CreateGroupModalProps) {
  const [roomName, setRoomName] = useState('Sala de Amigos MSN');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleContact = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    onCreate(roomName.trim() || 'Grupo MSN', selectedIds);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm bg-white rounded-xl shadow-2xl border-2 border-sky-300 overflow-hidden">
        <div className="msn-header-glass px-4 py-2.5 text-white flex items-center justify-between">
          <span className="font-bold text-sm flex items-center gap-1.5"><Users className="w-4 h-4" /> Iniciar Chat Grupal</span>
          <button type="button" onClick={onClose} className="hover:bg-white/20 p-1 rounded cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <label className="text-xs font-bold text-sky-900">Nombre de la conversación:</label>
            <input type="text" value={roomName} onChange={(e) => setRoomName(e.target.value)} className="w-full mt-1 px-2.5 py-1.5 text-sm border border-sky-300 rounded" />
          </div>
          <div>
            <span className="text-xs font-bold text-sky-900">Selecciona contactos ({selectedIds.length}):</span>
            <div className="mt-1.5 max-h-40 overflow-y-auto border border-sky-200 rounded p-1.5 space-y-1">
              {contacts.length === 0 ? (
                <p className="text-xs text-gray-400 italic p-2">No hay otros contactos disponibles.</p>
              ) : (
                contacts.map((c) => (
                  <button key={c.id} type="button" onClick={() => toggleContact(c.id)} className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded text-xs cursor-pointer ${selectedIds.includes(c.id) ? 'bg-sky-100 text-sky-900 font-bold' : 'hover:bg-gray-50'}`}>
                    <span>{c.username}</span>
                    {selectedIds.includes(c.id) && <Check className="w-3.5 h-3.5 text-sky-600" />}
                  </button>
                ))
              )}
            </div>
          </div>
          <button type="submit" disabled={selectedIds.length === 0} className="w-full py-2 msn-btn-glossy text-sky-950 font-bold text-xs rounded disabled:opacity-50 cursor-pointer">
            Crear Sala de Chat
          </button>
        </div>
      </form>
    </div>
  );
}
