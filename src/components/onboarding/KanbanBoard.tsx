import { useState } from 'react';
import { 
  Clock, 
  User, 
  Calendar, 
  MoreVertical, 
  Plus,
  ChevronRight,
  AlertCircle
} from 'lucide-react';
import { motion } from 'motion/react';

const stages = [
  'Contract Signed',
  'Kickoff Done',
  'Data Migrated',
  'Training Done',
  'Go Live',
  'Completed'
];

const initialCards = [
  { id: '1', name: 'Acme Corp', csm: 'Alex Johnson', daysInStage: 4, targetGoLive: '2025-04-15', stage: 'Contract Signed', health: 'green' },
  { id: '2', name: 'Global Tech', csm: 'Sarah Smith', daysInStage: 12, targetGoLive: '2025-05-01', stage: 'Kickoff Done', health: 'amber' },
  { id: '3', name: 'Starlight Inc', csm: 'Alex Johnson', daysInStage: 2, targetGoLive: '2025-04-20', stage: 'Data Migrated', health: 'green' },
  { id: '4', name: 'Nexus Solutions', csm: 'Sarah Smith', daysInStage: 25, targetGoLive: '2025-03-30', stage: 'Training Done', health: 'red' },
  { id: '5', name: 'Cloud Nine', csm: 'Alex Johnson', daysInStage: 1, targetGoLive: '2025-04-10', stage: 'Go Live', health: 'green' },
];

export default function KanbanBoard() {
  const [cards, setCards] = useState(initialCards);

  const getHealthColor = (health: string) => {
    switch (health) {
      case 'green': return 'bg-primary';
      case 'amber': return 'bg-amber-500';
      case 'red': return 'bg-rose-500';
      default: return 'bg-zinc-300';
    }
  };

  return (
    <div className="flex gap-6 overflow-x-auto pb-8 min-h-[600px]">
      {stages.map((stage) => (
        <div key={stage} className="flex-shrink-0 w-80">
          <div className="flex items-center justify-between mb-4 px-2">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-zinc-900 text-sm">{stage}</h3>
              <span className="px-2 py-0.5 bg-zinc-100 text-zinc-500 rounded-full text-[10px] font-bold">
                {cards.filter(c => c.stage === stage).length}
              </span>
            </div>
            <button className="p-1 hover:bg-zinc-100 rounded transition-colors">
              <Plus className="w-4 h-4 text-zinc-400" />
            </button>
          </div>

          <div className="space-y-4">
            {cards.filter(c => c.stage === stage).map((card) => (
              <motion.div
                key={card.id}
                layoutId={card.id}
                className="bg-white p-4 rounded-xl border border-zinc-200 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className={`w-2 h-2 rounded-full ${getHealthColor(card.health)}`} />
                  <button className="opacity-0 group-hover:opacity-100 transition-opacity">
                    <MoreVertical className="w-4 h-4 text-zinc-400" />
                  </button>
                </div>
                
                <h4 className="font-bold text-zinc-900 mb-4">{card.name}</h4>
                
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <User className="w-3 h-3" />
                    {card.csm}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <Clock className="w-3 h-3" />
                    {card.daysInStage} days in stage
                  </div>
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <Calendar className="w-3 h-3" />
                    Target: {card.targetGoLive}
                  </div>
                </div>

                {card.health === 'red' && (
                  <div className="mt-4 p-2 bg-rose-50 rounded-lg flex items-center gap-2 text-[10px] font-medium text-rose-600">
                    <AlertCircle className="w-3 h-3" />
                    Critical Delay
                  </div>
                )}
              </motion.div>
            ))}
            
            {cards.filter(c => c.stage === stage).length === 0 && (
              <div className="h-24 border-2 border-dashed border-zinc-100 rounded-xl flex items-center justify-center text-zinc-300 text-xs italic">
                No accounts in this stage
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
