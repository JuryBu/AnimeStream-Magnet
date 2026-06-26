import { motion } from 'framer-motion'

function ProgressBar({ progress = 0, showLabel = true, size = 'md', animated = true }) {
    const percentage = Math.min(100, Math.max(0, progress * 100))

    const sizeClasses = {
        sm: 'h-1.5',
        md: 'h-2.5',
        lg: 'h-4',
    }

    return (
        <div className="w-full">
            <div className={`progress-bar ${sizeClasses[size]} rounded-full overflow-hidden`}>
                <motion.div
                    className={`h-full rounded-full ${animated ? 'progress-fill' : 'bg-gradient-to-r from-pink-400 via-purple-400 to-blue-400'}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${percentage}%` }}
                    transition={{ duration: 0.5, ease: 'easeOut' }}
                />
            </div>
            {showLabel && (
                <div className="flex justify-between mt-1 text-xs text-gray-500">
                    <span>{percentage.toFixed(1)}%</span>
                    {percentage === 100 && <span className="text-green-500">✓ 完成</span>}
                </div>
            )}
        </div>
    )
}

export default ProgressBar
