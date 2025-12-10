import * as path from 'path'
import * as os from 'os'
import * as crypto from 'crypto'
import { Injectable } from '@angular/core'
import { ConfigService, PlatformService, HostAppService, Platform, ClipboardImageData } from 'tabby-core'

@Injectable({ providedIn: 'root' })
export class ImagePasteService {
    private pastedImagePaths: string[] = []
    private imageCounter = 0

    constructor (
        private config: ConfigService,
        private platform: PlatformService,
        private hostApp: HostAppService,
    ) {
        // Register cleanup on app exit if enabled
        if (typeof window !== 'undefined') {
            window.addEventListener('beforeunload', () => {
                this.cleanupOnExit()
            })
        }
    }

    /**
     * Gets the directory where pasted images should be saved
     * @param cwd Current working directory of the terminal (for 'cwd' mode)
     */
    getImageSaveDirectory (cwd?: string | null): string {
        const location = this.config.store.terminal.imagePasteLocation
        const customTempDir = this.config.store.terminal.imagePasteTempDirectory

        if (location === 'cwd' && cwd) {
            return cwd
        }

        // Use custom temp directory if specified, otherwise use system temp
        if (customTempDir && customTempDir.trim()) {
            return customTempDir
        }

        return path.join(os.tmpdir(), 'tabby-pasted-images')
    }

    /**
     * Generates a unique filename for the pasted image
     */
    generateImageFilename (): string {
        const timestamp = Date.now()
        const random = crypto.randomBytes(4).toString('hex')
        this.imageCounter++
        return `pasted-image-${timestamp}-${this.imageCounter}-${random}.png`
    }

    /**
     * Saves a clipboard image to the configured location
     * @param imageData The image data from clipboard
     * @param cwd Current working directory of the terminal
     * @returns The file path where the image was saved, or null if failed
     */
    async saveClipboardImage (imageData: ClipboardImageData, cwd?: string | null): Promise<string | null> {
        try {
            const fs = await import('fs/promises')
            const saveDir = this.getImageSaveDirectory(cwd)

            // Ensure directory exists
            try {
                await fs.mkdir(saveDir, { recursive: true })
            } catch {
                // Directory might already exist
            }

            const filename = this.generateImageFilename()
            const filePath = path.join(saveDir, filename)

            await fs.writeFile(filePath, imageData.data)

            // Track this file for potential cleanup
            const location = this.config.store.terminal.imagePasteLocation
            if (location === 'temp') {
                this.pastedImagePaths.push(filePath)
            }

            return filePath
        } catch (error) {
            console.error('Failed to save clipboard image:', error)
            return null
        }
    }

    /**
     * Formats a file path for the current platform's shell
     * Handles proper escaping and quoting
     */
    formatPathForShell (filePath: string): string {
        if (this.hostApp.platform === Platform.Windows) {
            // On Windows, wrap in quotes if path contains spaces
            if (filePath.includes(' ')) {
                return `"${filePath}"`
            }
            return filePath
        } else {
            // On Unix-like systems, escape spaces and special characters
            return filePath.replace(/([\\'" ])/g, '\\$1')
        }
    }

    /**
     * Checks if image paste is enabled
     */
    isImagePasteEnabled (): boolean {
        return this.config.store.terminal.imagePaste ?? true
    }

    /**
     * Cleans up all pasted images in the temp directory on exit
     */
    async cleanupOnExit (): Promise<void> {
        if (!this.config.store.terminal.imagePasteCleanupOnExit) {
            return
        }

        try {
            const fs = await import('fs/promises')

            for (const filePath of this.pastedImagePaths) {
                try {
                    await fs.unlink(filePath)
                } catch {
                    // File might already be deleted
                }
            }

            // Try to remove the temp directory if empty
            const tempDir = this.getImageSaveDirectory()
            if (tempDir.includes('tabby-pasted-images')) {
                try {
                    await fs.rmdir(tempDir)
                } catch {
                    // Directory might not be empty or might not exist
                }
            }
        } catch (error) {
            console.error('Failed to cleanup pasted images:', error)
        }

        this.pastedImagePaths = []
    }

    /**
     * Manually triggers cleanup of all tracked pasted images
     */
    async cleanupAllImages (): Promise<number> {
        const fs = await import('fs/promises')
        let deletedCount = 0

        for (const filePath of [...this.pastedImagePaths]) {
            try {
                await fs.unlink(filePath)
                deletedCount++
                this.pastedImagePaths = this.pastedImagePaths.filter(p => p !== filePath)
            } catch {
                // File might already be deleted
            }
        }

        return deletedCount
    }

    /**
     * Gets the count of tracked pasted images
     */
    getTrackedImageCount (): number {
        return this.pastedImagePaths.length
    }
}
